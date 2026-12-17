# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Extracción de embeddings con encoders congelados y caché invalidable.

Ventanas de window_s segundos cada stride_s segundos, num_frames cuadros muestreados
uniformemente por TIMESTAMP real (no por FPS supuesto). El tiempo de cada ventana es su centro.
Clave de caché = SHA-256(video) + encoder + revisión del modelo + parámetros de muestreo.
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch

from .. import paths
from ..video import decode

ENCODERS = {
    "r3d_18": {"dim": 512, "size": 112, "revision": "torchvision:R3D_18_Weights.KINETICS400_V1",
               "license": "BSD-3 (torchvision); pesos entrenados en Kinetics-400"},
    "videomae": {"dim": 768, "size": 224, "hf_id": "MCG-NJU/videomae-base-finetuned-kinetics",
                 "license": "CC BY-NC 4.0 (uso no comercial)"},
    # Encoder por CUADRO (Apache-2.0: permite uso comercial). Cada cuadro se codifica una sola vez y la
    # ventana se resume como [media de los 16 CLS, último − primero] → 2 × 384 = 768 dimensiones.
    # Foveación en manos (ver features/hands.py): DINOv2 sobre el recorte de las manos y esqueleto.
    "hands_dino": {"dim": 768, "license": "Apache-2.0 (DINOv2) + BSD-3 (torchvision Keypoint R-CNN)", "derived": True},
    "pose": {"dim": 81, "license": "BSD-3 (torchvision Keypoint R-CNN, pesos COCO)", "derived": True},
    "dinov2": {"dim": 768, "size": 224, "hf_id": "facebook/dinov2-small", "per_frame": True,
               "license": "Apache-2.0"},
    # Encoder de VIDEO predictivo (V-JEPA 2, Meta, MIT: permite uso comercial). Entiende movimiento, no solo
    # apariencia: lo que falta a DINOv2 para separar «tomar» de «soltar». Se aplica al clip del recorte de
    # manos (16 cuadros, 224 px) → [media de tokens, 2.ª mitad − 1.ª mitad] → 2 × 1024 = 2048 dimensiones.
    "vjepa2": {"dim": 1024, "size": 224, "hf_id": "facebook/vjepa2-vitl-fpc64-256", "license": "MIT"},
    "hands_vjepa2": {"dim": 2048, "license": "MIT (V-JEPA 2) + BSD-3 (torchvision Keypoint R-CNN)", "derived": True},
}


def dim(encoder: str) -> int:
    return sum(ENCODERS[e]["dim"] for e in encoder.split("+"))


class Encoder:
    def __init__(self, name: str, device: str | None = None):
        self.name, self.spec = name, ENCODERS[name]
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        torch.manual_seed(42)
        if name == "r3d_18":
            from torchvision.models.video import R3D_18_Weights, r3d_18
            m = r3d_18(weights=R3D_18_Weights.KINETICS400_V1)
            m.fc = torch.nn.Identity()
            self.mean = torch.tensor([0.43216, 0.394666, 0.37645]).view(1, 3, 1, 1, 1)
            self.std = torch.tensor([0.22803, 0.22145, 0.216989]).view(1, 3, 1, 1, 1)
            self.revision = self.spec["revision"]
        elif name == "dinov2":
            from huggingface_hub import model_info
            from transformers import AutoModel
            self.revision = model_info(self.spec["hf_id"]).sha
            m = AutoModel.from_pretrained(self.spec["hf_id"], revision=self.revision)
            self.mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
            self.std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)
        elif name == "vjepa2":
            from huggingface_hub import model_info
            from transformers import AutoModel
            self.revision = model_info(self.spec["hf_id"]).sha
            m = AutoModel.from_pretrained(self.spec["hf_id"], revision=self.revision, attn_implementation="sdpa")
            self.mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 1, 3, 1, 1)  # ImageNet (procesador oficial)
            self.std = torch.tensor([0.229, 0.224, 0.225]).view(1, 1, 3, 1, 1)
        else:
            from huggingface_hub import model_info
            from transformers import VideoMAEModel
            self.revision = model_info(self.spec["hf_id"]).sha
            m = VideoMAEModel.from_pretrained(self.spec["hf_id"], revision=self.revision,
                                              use_safetensors=None)
            self.mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 1, 3, 1, 1)  # ImageNet (procesador oficial)
            self.std = torch.tensor([0.229, 0.224, 0.225]).view(1, 1, 3, 1, 1)
        self.model = m.eval().to(self.device)

    @torch.inference_mode()
    def frames(self, imgs: np.ndarray) -> np.ndarray:
        """imgs: (B, H, W, 3) uint8 → (B, 384) token CLS (solo encoders por cuadro)."""
        x = (torch.from_numpy(imgs).float().div_(255).permute(0, 3, 1, 2) - self.mean) / self.std
        return self.model(pixel_values=x.to(self.device)).pooler_output.float().cpu().numpy()

    @torch.inference_mode()
    def clip_motion(self, clips: np.ndarray) -> np.ndarray:
        """V-JEPA 2: clips (B, T, H, W, 3) uint8 → (B, 2·D) = [media de tokens, 2.ª mitad − 1.ª mitad en el tiempo].
        Los tokens salen ordenados (tiempo/2, alto/16, ancho/16): la diferencia entre mitades resume el movimiento."""
        x = (torch.from_numpy(clips).float().div_(255).permute(0, 1, 4, 2, 3) - self.mean) / self.std  # B,T,C,H,W
        with torch.autocast(self.device, enabled=self.device == "cuda"):
            h = self.model(pixel_values_videos=x.to(self.device), skip_predictor=True).last_hidden_state
        h = h.float()
        t = h.reshape(h.shape[0], clips.shape[1] // 2, -1, h.shape[-1]).mean(2)  # (B, T/2, D)
        half = t.shape[1] // 2
        return torch.cat([t.mean(1), t[:, half:].mean(1) - t[:, :half].mean(1)], 1).cpu().numpy()

    @torch.inference_mode()
    def __call__(self, clips: np.ndarray) -> np.ndarray:
        """clips: (B, T, H, W, 3) uint8 ya recortados a size×size."""
        x = torch.from_numpy(clips).float().div_(255)
        if self.name == "r3d_18":
            x = (x.permute(0, 4, 1, 2, 3) - self.mean) / self.std          # B,C,T,H,W
            out = self.model(x.to(self.device))
        else:
            x = (x.permute(0, 1, 4, 2, 3) - self.mean) / self.std          # B,T,C,H,W
            with torch.autocast(self.device, enabled=self.device == "cuda"):
                out = self.model(pixel_values=x.to(self.device)).last_hidden_state.mean(1)
        return out.float().cpu().numpy()


def _frames_at(path: Path, fps_target: float, size: int):
    """Decodifica una sola vez y guarda cuadros cada 1/fps_target s (por timestamp), lado corto = size,
    recorte central cuadrado."""
    times, frames, next_t = [], [], 0.0
    for _, t, img in decode.iter_frames(path, size=size):
        if t + 1e-6 < next_t:
            continue
        h, w = img.shape[:2]
        y0, x0 = (h - size) // 2, (w - size) // 2
        frames.append(img[y0:y0 + size, x0:x0 + size])
        times.append(t)
        next_t += 1.0 / fps_target
    return np.asarray(times), np.stack(frames)


def windows(times: np.ndarray, window_s: float, stride_s: float, num_frames: int):
    """Devuelve (centros, índices (N, num_frames)). Ventanas que se salen del video se recortan al borde."""
    dur = times[-1]
    centers = np.arange(0.0, dur + 1e-6, stride_s)  # centros desde t=0; bordes se recortan
    offs = np.linspace(-window_s / 2, window_s / 2, num_frames, endpoint=False) + window_s / num_frames / 2
    idx = np.searchsorted(times, np.clip(centers[:, None] + offs[None], 0, dur))
    return centers, np.clip(idx, 0, len(times) - 1)


def cache_key_raw(video_sha: str, name: str, revision: str, cfg: dict) -> str:
    s = json.dumps({"v": video_sha, "enc": name, "rev": revision,
                    **{k: cfg[k] for k in ("window_s", "stride_s", "num_frames")}}, sort_keys=True)
    return hashlib.sha256(s.encode()).hexdigest()[:16]


def cache_key(video_sha: str, enc: Encoder, cfg: dict) -> str:
    s = json.dumps({"v": video_sha, "enc": enc.name, "rev": enc.revision,
                    **{k: cfg[k] for k in ("window_s", "stride_s", "num_frames")}}, sort_keys=True)
    return hashlib.sha256(s.encode()).hexdigest()[:16]


def extract_video(path: Path, enc: Encoder, cfg: dict, video_sha: str, out_dir: Path,
                  batch: int = 8) -> Path:
    key = cache_key(video_sha, enc, cfg)
    out = out_dir / f"{key}.npz"
    if out.exists():
        return out
    t0 = time.time()
    fps_target = cfg["num_frames"] / cfg["window_s"]
    times, frames = _frames_at(path, fps_target, enc.spec["size"])
    centers, idx = windows(times, cfg["window_s"], cfg["stride_s"], cfg["num_frames"])
    if enc.spec.get("per_frame"):
        emb = np.concatenate([enc.frames(frames[i:i + 32]) for i in range(0, len(frames), 32)])
        feats = [np.concatenate([emb[idx].mean(1), emb[idx[:, -1]] - emb[idx[:, 0]]], 1)]
    else:
        feats = [enc(frames[idx[i:i + batch]]) for i in range(0, len(idx), batch)]
    out_dir.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, feats=np.concatenate(feats).astype(np.float16), centers_s=centers,
                        meta=json.dumps({"video_sha256": video_sha, "encoder": enc.name,
                                         "revision": enc.revision, **cfg,
                                         "seconds": round(time.time() - t0, 1)}))
    return out


def run(encoder: str, cfg: dict, limit: int | None = None) -> None:
    log = json.loads((paths.VIDEOS / "download_log.json").read_text())
    enc = Encoder(encoder)
    index = {}
    for i, (vid, info) in enumerate(sorted(log.items())):
        if limit and i >= limit:
            break
        t0 = time.time()
        p = extract_video(Path(info["path"]), enc, cfg, info["sha256"], paths.FEATURES / encoder)
        index[vid] = str(p)
        print(f"{encoder} {vid}: {time.time() - t0:.0f} s", flush=True)
    (paths.FEATURES / encoder / "index.json").write_text(json.dumps(index, indent=2))
