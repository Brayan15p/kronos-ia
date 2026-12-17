# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Foveación guiada por manos + esqueleto como modalidad.

Por cada cuadro (8 fps, por timestamp real):
1. Keypoint R-CNN de torchvision (BSD-3; 17 puntos COCO) a 2 fps → muñecas, codos, hombros, caderas.
   (MediaPipe en Python necesita libEGL del sistema, no disponible aquí; en el navegador Kronos ya
   usa MediaPipe, cuyos puntos de muñeca/codo/hombro tienen equivalente directo en COCO.)
2. Región foveada: caja cuadrada alrededor de muñecas y codos de ambos brazos, con margen; se
   recorta del cuadro a 480 px y se codifica con DINOv2 (Apache-2.0). Entre detecciones se mantiene
   la última caja; si nunca hubo detección, se usa el centro.
3. Características de pose: tren superior normalizado (centro = hombros, escala = ancho de hombros)
   y su velocidad; entre detecciones se mantiene la última pose.

Encoders que produce:
- "hands_dino": [media de CLS del recorte, último − primero] → 768 dims.
- "pose":       [media de puntos, desviación, velocidad media absoluta] de 9 puntos × 3 → 81 dims.
- "hands_vjepa2" (opcional, `extract --encoder hands_vjepa2`): V-JEPA 2 sobre el CLIP del mismo recorte → 2048 dims.
  Reutiliza la detección: una sola pasada produce los tres.
Ver docs/AI_MODELS_ROADMAP.md (inspirado en la visión foveada: gastar cómputo donde ocurre la operación).
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np

from .. import paths
from ..video import decode

HAND_IDX = [7, 8, 9, 10]                  # COCO: codos y muñecas
UPPER_IDX = [0, 5, 6, 7, 8, 9, 10, 11, 12]  # nariz, hombros, codos, muñecas, caderas
L_SH, R_SH = 5, 6
CROP = 224
POSE_EVERY = 4                            # pose cada 4 cuadros muestreados (8 fps → 2 fps)


def _detector():
    import torch
    from torchvision.models.detection import KeypointRCNN_ResNet50_FPN_Weights, keypointrcnn_resnet50_fpn
    torch.set_num_threads(4)
    return keypointrcnn_resnet50_fpn(weights=KeypointRCNN_ResNet50_FPN_Weights.COCO_V1,
                                     min_size=320, max_size=576).eval()


def _detect(model, img: np.ndarray):
    """→ (17, 3) [x_norm, y_norm, score] de la persona más confiable, o None."""
    import torch
    with torch.inference_mode():
        o = model([torch.from_numpy(img).permute(2, 0, 1).float() / 255])[0]
    if not len(o["scores"]) or o["scores"][0] < 0.5:
        return None
    k = o["keypoints"][0].numpy()
    h, w = img.shape[:2]
    sc = (o["keypoints_scores"][0].sigmoid().numpy() if "keypoints_scores" in o else np.ones(17))
    return np.stack([k[:, 0] / w, k[:, 1] / h, sc], 1).astype(np.float32)


def hand_box(pts: np.ndarray, w: int, h: int, pad: float = 0.6) -> tuple[int, int, int]:
    """pts: (N, 2) en píxeles de los puntos de las manos → (x0, y0, lado) cuadrado dentro de la imagen."""
    x0, y0 = pts.min(0)
    x1, y1 = pts.max(0)
    side = max(x1 - x0, y1 - y0)
    side = int(np.clip(side * (1 + 2 * pad), min(w, h) * 0.25, min(w, h)))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    xs = int(np.clip(cx - side / 2, 0, w - side))
    ys = int(np.clip(cy - side / 2, 0, h - side))
    return xs, ys, side


def pose_features(P: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """P: (T, 17, 3) [x, y, score] normalizados 0–1 → (T, 9, 3) centrados/escalados."""
    U = P[:, UPPER_IDX].copy()
    sh = (P[:, L_SH, :2] + P[:, R_SH, :2]) / 2
    scale = np.linalg.norm(P[:, L_SH, :2] - P[:, R_SH, :2], axis=1).clip(1e-3)[:, None]
    U[..., :2] = (U[..., :2] - sh[:, None]) / scale[..., None]
    U[~valid] = 0.0
    return U


def _cache_paths(video_sha: str, cfg: dict, out_dirs: dict, dino, vjepa=None) -> dict[str, Path]:
    from .extract import cache_key_raw
    rev = {"hands_dino": dino.revision, "pose": "tv-keypointrcnn-coco-v1"}
    if vjepa is not None:
        rev["hands_vjepa2"] = vjepa.revision
    return {n: out_dirs[n] / f"{cache_key_raw(video_sha, n, rev[n], cfg)}.npz" for n in rev}


def extract_video(path: Path, video_sha: str, cfg: dict, out_dirs: dict, dino, vjepa=None, batch: int = 8) -> float | None:
    """→ fracción de cuadros con persona detectada (None si venía de la caché)."""
    cached = _cache_paths(video_sha, cfg, out_dirs, dino, vjepa)
    if all(p.exists() for p in cached.values()):  # ya calculado (p. ej. traído de Hugging Face)
        for n, p in cached.items():
            out_dirs[n + "_index"][video_sha] = str(p)
        return None
    import cv2
    fps_target = cfg["num_frames"] / cfg["window_s"]
    det = _detector()
    times, crops, poses, valid, next_t = [], [], [], [], 0.0
    last_box, last_P, n = None, None, 0
    for _, t, img in decode.iter_frames(path, size=480):
        if t + 1e-6 < next_t:
            continue
        next_t += 1.0 / fps_target
        h, w = img.shape[:2]
        if n % POSE_EVERY == 0:
            small = cv2.resize(img, (round(w * 320 / h), 320), interpolation=cv2.INTER_AREA)
            P = _detect(det, small)
            if P is not None:
                last_P, last_box = P, hand_box(P[HAND_IDX, :2] * [w, h], w, h)
        n += 1
        ok = last_P is not None
        box = last_box or ((w - min(w, h)) // 2, (h - min(w, h)) // 2, min(w, h))
        xs, ys, side = box
        crops.append(cv2.resize(img[ys:ys + side, xs:xs + side], (CROP, CROP), interpolation=cv2.INTER_AREA))
        poses.append(last_P if ok else np.zeros((17, 3), np.float32)); valid.append(ok); times.append(t)
    from .extract import windows
    times = np.asarray(times)
    centers, idx = windows(times, cfg["window_s"], cfg["stride_s"], cfg["num_frames"])
    crops = np.stack(crops)
    emb = np.concatenate([dino.frames(crops[i:i + 32]) for i in range(0, len(crops), 32)])
    f_hands = np.concatenate([emb[idx].mean(1), emb[idx[:, -1]] - emb[idx[:, 0]]], 1)
    U = pose_features(np.stack(poses), np.asarray(valid)).reshape(len(times), -1)
    vel = np.abs(np.diff(U, axis=0, prepend=U[:1]))
    f_pose = np.concatenate([U[idx].mean(1), U[idx].std(1), vel[idx].mean(1)], 1)
    feats = {"hands_dino": f_hands, "pose": f_pose}
    if vjepa is not None:
        feats["hands_vjepa2"] = np.concatenate([vjepa.clip_motion(crops[idx[i:i + batch]])
                                                for i in range(0, len(idx), batch)])
    meta = {"video_sha256": video_sha, "detected_ratio": float(np.mean(valid)),
            "pose_model": "torchvision KeypointRCNN_ResNet50_FPN_Weights.COCO_V1", **cfg}
    for name, F in feats.items():
        out = cached[name]
        out.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(out, feats=F.astype(np.float16), centers_s=centers,
                            meta=json.dumps({**meta, "encoder": name}))
        out_dirs[name + "_index"][video_sha] = str(out)
    return meta["detected_ratio"]


def run(cfg: dict, limit: int | None = None, with_vjepa: bool = False) -> None:
    from .extract import Encoder
    log = json.loads((paths.VIDEOS / "download_log.json").read_text())
    dino = Encoder("dinov2")
    vjepa = Encoder("vjepa2") if with_vjepa else None
    names = ["hands_dino", "pose"] + (["hands_vjepa2"] if with_vjepa else [])
    dirs = {**{n: paths.FEATURES / n for n in names}, **{n + "_index": {} for n in names}}
    index = {n: {} for n in names}
    for i, (vid, info) in enumerate(sorted(log.items())):
        if limit and i >= limit:
            break
        t0 = time.time()
        ratio = extract_video(Path(info["path"]), info["sha256"], cfg, dirs, dino, vjepa)
        for n in index:
            index[n][vid] = dirs[n + "_index"][info["sha256"]]
        det = "" if ratio is None else f" · brazos detectados en {ratio:.0%} de los cuadros" + (
            " (BAJO: el recorte cae al centro; acerca la cámara)" if ratio < 0.5 else "")
        print(f"{'+'.join(names)} {vid}: {time.time() - t0:.0f} s{det}", flush=True)
    for n in index:
        (paths.FEATURES / n / "index.json").write_text(json.dumps(index[n], indent=2))
