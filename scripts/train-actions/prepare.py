# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Convierte IKEA ASM (pose 2D OpenPose + gt_segments.json) en ventanas .npz para entrenar.

    python prepare.py --root /ruta/ikea_asm --out data/ikea_windows.npz

Estructura esperada (la del dataset oficial):
    <root>/gt_segments.json                       # formato ActivityNet: database/<video>/annotation
    <root>/<video_id>/.../pose2d/**/*_keypoints.json  # un JSON OpenPose por cuadro
"""
from __future__ import annotations

import argparse
import glob
import json
import os

import numpy as np

from common import BODY25_IDX, N_JOINTS, THERBLIGS, normalize, to_therblig


def load_pose(video_dir: str) -> np.ndarray | None:
    files = sorted(glob.glob(os.path.join(video_dir, "**", "pose2d", "**", "*keypoints.json"),
                             recursive=True))
    if not files:
        return None
    frames = []
    for f in files:
        with open(f) as fh:
            people = json.load(fh).get("people", [])
        if not people:
            frames.append(np.zeros((N_JOINTS, 3), np.float32))
            continue
        # la persona con más confianza total
        kp = max((np.array(p["pose_keypoints_2d"], np.float32).reshape(-1, 3) for p in people),
                 key=lambda k: k[:, 2].sum())
        frames.append(kp[BODY25_IDX])
    return np.stack(frames)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--out", default="data/ikea_windows.npz")
    ap.add_argument("--win", type=int, default=32)
    ap.add_argument("--stride", type=int, default=8)
    a = ap.parse_args()

    with open(os.path.join(a.root, "gt_segments.json")) as fh:
        db = json.load(fh)["database"]

    X, y, groups = [], [], []
    for vid, info in db.items():
        pose = load_pose(os.path.join(a.root, vid))
        if pose is None:
            continue
        pose = normalize(pose)
        for seg in info.get("annotation", []):
            s, e = (int(v) for v in seg["segment"])
            label = THERBLIGS.index(to_therblig(seg["label"]))
            for t in range(s, max(s + 1, e - a.win + 1), a.stride):
                w = pose[t:t + a.win]
                if len(w) == a.win:
                    X.append(w); y.append(label); groups.append(vid)
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    np.savez_compressed(a.out, X=np.array(X, np.float32), y=np.array(y), groups=np.array(groups))
    print(f"{len(X)} ventanas de {len(set(groups))} videos -> {a.out}")
    print("Distribución:", {THERBLIGS[i]: int(c) for i, c in zip(*np.unique(y, return_counts=True))})


if __name__ == "__main__":
    main()
