# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Estadísticas del manifiesto: clases, duraciones, cobertura y verificación frames↔anotación."""
from __future__ import annotations

import pandas as pd


def describe(man: pd.DataFrame, meta: dict) -> dict:
    cls = (man.groupby(["split", "original_action_label"]).duration_ms.agg(["count", "sum"])
           .reset_index().rename(columns={"count": "segments", "sum": "total_ms"}))
    frame_check = {v: {"decoded": m["n_decoded_frames"], "db": m["nframes_db"],
                       "last_annotated": m["last_annotated_frame"],
                       "annotation_within_video": m["last_annotated_frame"] < m["n_decoded_frames"]}
                   for v, m in meta.items()}
    return {
        "videos_per_split": man.groupby("split").video_id.nunique().to_dict(),
        "segments_per_split": man.groupby("split").size().to_dict(),
        "hours_per_split": (man.groupby("split").duration_ms.sum() / 3.6e6).round(3).to_dict(),
        "fps_values": sorted(set(round(m["fps"], 3) for m in meta.values())),
        "segment_duration_ms": man.duration_ms.describe().round(1).to_dict(),
        "per_class": cls.to_dict(orient="records"),
        "frame_check": frame_check,
    }
