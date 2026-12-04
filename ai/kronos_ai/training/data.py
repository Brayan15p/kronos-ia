# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Une embeddings (por ventana) con etiquetas reales (frame del centro de cada ventana)."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from .. import paths
from ..datasets import ikea_asm


def load_sequences(encoder: str, manifest: pd.DataFrame | None = None) -> dict[str, dict]:
    man = manifest if manifest is not None else pd.read_parquet(paths.DATA_ROOT / "manifest.parquet")
    meta = json.loads((paths.DATA_ROOT / "video_meta.json").read_text())
    names = encoder.split("+")  # fusión temprana: "videomae+dinov2" concatena características
    indexes = [json.loads((paths.FEATURES / e / "index.json").read_text()) for e in names]
    seqs = {}
    for vid in indexes[0]:
        if vid not in meta or any(vid not in ix for ix in indexes):
            continue
        zs = [np.load(ix[vid]) for ix in indexes]
        for z in zs[1:]:
            assert np.allclose(z["centers_s"], zs[0]["centers_s"]), f"ventanas distintas en {vid}"
        z = zs[0]
        x = np.concatenate([q["feats"].astype(np.float32) for q in zs], 1)
        fps, n = meta[vid]["fps"], meta[vid]["n_decoded_frames"]
        lab = ikea_asm.frame_labels(man, vid, n)
        fr = np.clip(np.round(z["centers_s"] * fps).astype(int), 0, n - 1)
        seqs[vid] = {"x": x, "y": lab[fr], "t": z["centers_s"],
                     "split": man[man.video_id == vid].split.iloc[0]}
    return seqs
