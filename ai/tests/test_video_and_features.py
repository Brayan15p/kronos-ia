# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
import numpy as np

from kronos_ai.features.extract import windows
from kronos_ai.video import decode


def test_probe_and_timestamps(synthetic_video):
    info = decode.probe(synthetic_video)
    assert abs(info["fps"] - 10) < 1e-6
    ts = [t for _, t, _ in decode.iter_frames(synthetic_video)]
    assert len(ts) == 30 and np.allclose(np.diff(ts), 0.1, atol=1e-3)
    assert decode.count_frames(synthetic_video) == 30


def test_windows_cover_video_and_clip_edges():
    times = np.arange(0, 10, 1 / 8)  # 10 s muestreados a 8 fps
    c, idx = windows(times, 2.0, 0.5, 16)
    assert idx.shape == (len(c), 16) and c[0] == 0 and c[-1] <= times[-1]
    assert idx.min() >= 0 and idx.max() < len(times)
    mid = idx[len(c) // 2]
    assert np.all(np.diff(mid) >= 0) and (times[mid[-1]] - times[mid[0]]) <= 2.0
