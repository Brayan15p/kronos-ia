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
    index = json.loads((paths.FEATURES / encoder / "index.json").read_text())
    seqs = {}
    for vid, f in index.items():
        if vid not in meta:
            continue
        z = np.load(f)
        fps, n = meta[vid]["fps"], meta[vid]["n_decoded_frames"]
        lab = ikea_asm.frame_labels(man, vid, n)
        fr = np.clip(np.round(z["centers_s"] * fps).astype(int), 0, n - 1)
        seqs[vid] = {"x": z["feats"].astype(np.float32), "y": lab[fr], "t": z["centers_s"],
                     "split": man[man.video_id == vid].split.iloc[0]}
    return seqs
