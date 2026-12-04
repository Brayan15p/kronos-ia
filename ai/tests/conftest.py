# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Fixtures SINTÉTICOS (solo para pruebas; no son datos de IKEA ASM ni predicciones reales)."""
import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def synthetic_gt_segments(tmp_path):
    db = {"database": {
        "Lack_Side_Table/0001_a": {"subset": "training", "annotation": [
            {"label": "NA", "segment": [0, 9]}, {"label": "pick up leg", "segment": [10, 29]},
            {"label": "spin leg", "segment": [30, 49]}]},
        "Lack_Side_Table/0002_b": {"subset": "training", "annotation": [
            {"label": "NA", "segment": [0, 19]}, {"label": "spin leg", "segment": [20, 49]}]},
        "Lack_Side_Table/0003_c": {"subset": "testing", "annotation": [
            {"label": "pick up leg", "segment": [0, 24]}, {"label": "NA", "segment": [25, 49]}]},
    }, "version": "SYNTHETIC"}
    (tmp_path / "gt_segments.json").write_text(json.dumps(db))
    return tmp_path


@pytest.fixture
def synthetic_video(tmp_path):
    """Video sintético de 3 s a 10 fps (cuadros de color), generado con PyAV."""
    import av
    p = tmp_path / "synthetic.mp4"
    with av.open(str(p), "w") as c:
        s = c.add_stream("mpeg4", rate=10)
        s.width, s.height, s.pix_fmt = 64, 48, "yuv420p"
        for i in range(30):
            img = np.full((48, 64, 3), i * 8, np.uint8)
            for pk in s.encode(av.VideoFrame.from_ndarray(img, format="rgb24")):
                c.mux(pk)
        for pk in s.encode():
            c.mux(pk)
    return p
