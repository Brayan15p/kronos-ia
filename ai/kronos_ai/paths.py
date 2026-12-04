# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Rutas de datos: siempre FUERA del repositorio (nunca se suben videos, features ni pesos)."""
from __future__ import annotations

import os
from pathlib import Path

DATA_ROOT = Path(os.environ.get("KRONOS_DATA", Path.home() / "kronos_data")).expanduser()
RAW = DATA_ROOT / "raw"            # zips/anotaciones oficiales
VIDEOS = DATA_ROOT / "videos"      # videos del piloto
FEATURES = DATA_ROOT / "features"  # caché de embeddings
RUNS = DATA_ROOT / "runs"          # checkpoints, TensorBoard, métricas
MODELS = DATA_ROOT / "models"      # modelos listos para inferencia


def ensure() -> None:
    for p in (RAW, VIDEOS, FEATURES, RUNS, MODELS):
        p.mkdir(parents=True, exist_ok=True)
