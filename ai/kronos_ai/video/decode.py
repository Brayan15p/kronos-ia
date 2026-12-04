# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Decodificación con PyAV usando timestamps reales (no se asume FPS fijo ni se extraen JPEG)."""
from __future__ import annotations

from pathlib import Path

import av
import numpy as np


def probe(path: str | Path) -> dict:
    with av.open(str(path)) as c:
        s = c.streams.video[0]
        fps = float(s.average_rate) if s.average_rate else float(s.guessed_rate)
        dur = float(c.duration / av.time_base) if c.duration else (s.frames / fps if s.frames else None)
        return {"fps": fps, "frames_header": int(s.frames or 0), "duration_s": dur,
                "width": s.codec_context.width, "height": s.codec_context.height,
                "codec": s.codec_context.name}


def iter_frames(path: str | Path, every: int = 1, size: int | None = None):
    """Itera (indice, t_segundos, rgb uint8 HxWx3). 'every' submuestrea por índice de frame."""
    import cv2
    with av.open(str(path)) as c:
        s = c.streams.video[0]
        s.thread_type = "AUTO"
        for i, f in enumerate(c.decode(s)):
            if i % every:
                continue
            img = f.to_ndarray(format="rgb24")
            if size:
                h, w = img.shape[:2]
                k = size / min(h, w)
                img = cv2.resize(img, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
            t = float(f.pts * s.time_base) if f.pts is not None else i / float(s.average_rate)
            yield i, t, img


def count_frames(path: str | Path) -> int:
    with av.open(str(path)) as c:
        s = c.streams.video[0]
        return sum(1 for _ in c.demux(s) if _.size)
