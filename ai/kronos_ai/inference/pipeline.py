# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Video → embeddings → cabeza entrenada → segmentos con tiempos en ms. Nunca simula predicciones:
si no hay modelo entrenado disponible, lanza ModelUnavailable."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import torch

from .. import paths
from ..features import extract
from ..models.heads import build
from ..video import decode
from .labels_es import to_es


class ModelUnavailable(RuntimeError):
    pass


def list_models(root: Path = paths.MODELS) -> list[dict]:
    out = []
    for c in sorted(root.glob("*/config.json")) if root.exists() else []:
        cfg = json.loads(c.read_text())
        out.append({"id": c.parent.name, "model_version": cfg["model_version"],
                    "encoder": cfg["encoder"], "head": cfg["head"],
                    "taxonomy_version": cfg["taxonomy_version"], "provenance": cfg["provenance"],
                    "test_metrics": cfg.get("test_metrics")})
    return out


def load_model(model_dir: Path):
    model_dir = Path(model_dir)
    if not (model_dir / "config.json").exists() or not (model_dir / "head.pt").exists():
        raise ModelUnavailable(f"No hay un modelo entrenado en {model_dir}")
    cfg = json.loads((model_dir / "config.json").read_text())
    head = build(cfg["head"], extract.dim(cfg["encoder"]), cfg.get("n_outputs", len(cfg["classes"])))
    head.load_state_dict(torch.load(model_dir / "head.pt", weights_only=True))  # formato seguro
    return cfg, head.eval()


def segments_from_probs(probs: np.ndarray, centers_s: np.ndarray, stride_s: float, classes: list[str],
                        tau: float, duration_s: float) -> list[dict]:
    lab = probs.argmax(1)
    segs, s = [], 0
    for i in range(1, len(lab) + 1):
        if i == len(lab) or lab[i] != lab[s]:
            start = max(0.0, centers_s[s] - stride_s / 2)
            end = min(duration_s, centers_s[i - 1] + stride_s / 2)
            conf = float(probs[s:i, lab[s]].mean())
            name = classes[lab[s]]
            segs.append({"start_ms": round(start * 1000), "end_ms": round(end * 1000),
                         "duration_ms": round((end - start) * 1000), "label": name,
                         "label_es": to_es(name), "is_background": name == "NA",
                         "confidence": round(conf, 4), "needs_review": conf < tau})
            s = i
    return segs


def analyze(video: str | Path, model_dir: str | Path, progress=lambda f: None) -> dict:
    cfg, head = load_model(Path(model_dir))
    info = decode.probe(video)
    sha = hashlib.sha256(Path(video).read_bytes()).hexdigest()
    progress(0.05)
    zs = []
    for name in cfg["encoder"].split("+"):  # fusión: misma rejilla de ventanas por encoder
        enc = extract.Encoder(name)
        zs.append(np.load(extract.extract_video(Path(video), enc, cfg["features"], sha,
                                                paths.FEATURES / "inference")))
    progress(0.85)
    z = zs[0]
    x = np.concatenate([q["feats"].astype(np.float32) for q in zs], 1)
    with torch.no_grad():
        o = head(torch.from_numpy(x.T[None]))[-1][0][:len(cfg["classes"])]
    probs = torch.softmax(o, 0).numpy().T
    dur = info["duration_s"] or float(z["centers_s"][-1])
    segs = segments_from_probs(probs, z["centers_s"], cfg["features"]["stride_s"], cfg["classes"],
                               cfg["abstention_threshold"], dur)
    warnings = ["Modelo experimental entrenado con muy pocos videos de IKEA ASM; no generaliza a "
                "procesos industriales sin reentrenar.",
                "Etiquetas en español: traducción propuesta, sin validar."]
    if not (0.9 < info["fps"] < 61):
        warnings.append(f"FPS inusual: {info['fps']}")
    progress(1.0)
    return {"model_version": cfg["model_version"], "taxonomy_version": cfg["taxonomy_version"],
            "video_duration_ms": round(dur * 1000), "fps": info["fps"], "segments": segs,
            "warnings": warnings, "provenance": cfg["provenance"]}
