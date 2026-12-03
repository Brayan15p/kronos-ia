# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Entrena el clasificador de therbligs y lo exporta a ONNX para el navegador.

    python train.py --data data/ikea_windows.npz --epochs 40
    python train.py --synthetic            # prueba rápida del pipeline sin dataset
"""
from __future__ import annotations

import argparse
import json
import os

import numpy as np
import torch
from torch import nn

from common import FEATS, MEDIAPIPE_IDX, N_JOINTS, THERBLIGS, ActionNet, WindowDataset


def synthetic(n=3000, win=32, seed=0):
    """Datos falsos con patrones distinguibles: solo verifican que todo corre."""
    rng = np.random.default_rng(seed)
    y = rng.integers(0, len(THERBLIGS), n)
    t = np.linspace(0, 2 * np.pi, win)[None, :, None]
    X = rng.normal(0, 0.3, (n, win, N_JOINTS, 3)).astype(np.float32)
    X[..., 0] += np.sin(t * (1 + y[:, None, None])) * 0.8
    groups = np.array([f"v{i % 60}" for i in range(n)])
    return X, y, groups


def split_by_video(groups, val_frac=0.2, seed=0):
    vids = np.unique(groups)
    np.random.default_rng(seed).shuffle(vids)
    val = set(vids[: max(1, int(len(vids) * val_frac))])
    m = np.array([g in val for g in groups])
    return ~m, m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data")
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--out", default="out")
    a = ap.parse_args()

    if a.synthetic:
        X, y, groups = synthetic()
    else:
        d = np.load(a.data)
        X, y, groups = d["X"], d["y"], d["groups"]
    tr, va = split_by_video(groups)  # separar por video evita fuga de datos
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    dl_tr = torch.utils.data.DataLoader(WindowDataset(X[tr], y[tr]), batch_size=128, shuffle=True)
    dl_va = torch.utils.data.DataLoader(WindowDataset(X[va], y[va]), batch_size=256)

    model = ActionNet().to(dev)
    counts = np.bincount(y[tr], minlength=len(THERBLIGS)) + 1
    loss_fn = nn.CrossEntropyLoss(weight=torch.tensor(counts.sum() / counts, dtype=torch.float32).to(dev))
    opt = torch.optim.AdamW(model.parameters(), 1e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.epochs)

    best = 0.0
    os.makedirs(a.out, exist_ok=True)
    for ep in range(a.epochs):
        model.train()
        for xb, yb in dl_tr:
            opt.zero_grad()
            loss = loss_fn(model(xb.to(dev)), yb.to(dev))
            loss.backward(); opt.step()
        sched.step()
        model.eval(); conf = np.zeros((len(THERBLIGS),) * 2, int)
        with torch.no_grad():
            for xb, yb in dl_va:
                p = model(xb.to(dev)).argmax(1).cpu().numpy()
                np.add.at(conf, (yb.numpy(), p), 1)
        acc = np.trace(conf) / conf.sum()
        rec = np.diag(conf) / np.maximum(conf.sum(1), 1)
        bal = rec[conf.sum(1) > 0].mean()
        print(f"época {ep + 1:3d}  pérdida {loss.item():.3f}  exactitud {acc:.3f}  exact. balanceada {bal:.3f}")
        if bal > best:
            best = bal
            torch.save(model.state_dict(), f"{a.out}/action_net.pt")

    model.load_state_dict(torch.load(f"{a.out}/action_net.pt"))
    model.cpu().eval()
    torch.onnx.export(model, torch.zeros(1, X.shape[1], FEATS), f"{a.out}/action_net.onnx",
                      input_names=["pose"], output_names=["logits"],
                      dynamic_axes={"pose": {0: "batch"}}, dynamo=False)
    with open(f"{a.out}/action_net.json", "w") as fh:
        json.dump({"classes": THERBLIGS, "window": int(X.shape[1]), "mediapipe_joints": MEDIAPIPE_IDX,
                   "normalization": "centro=cadera, escala=ancho de hombros",
                   "balanced_accuracy_val": round(float(best), 4),
                   "source": "synthetic" if a.synthetic else "IKEA ASM (CC BY-NC-SA, solo investigación)"},
                  fh, indent=2, ensure_ascii=False)
    print(f"Mejor exactitud balanceada (validación): {best:.3f} -> {a.out}/action_net.onnx")


if __name__ == "__main__":
    main()
