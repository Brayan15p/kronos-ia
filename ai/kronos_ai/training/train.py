# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Entrenamiento sobre embeddings congelados: cabeza lineal por ventana y MS-TCN++.

Reproducible (semilla), pesos de clase para el desbalance, validación separada, early stopping por
F1@25 de validación, checkpoints reanudables, TensorBoard y métricas por época. El test oficial se
evalúa UNA vez al final con el mejor checkpoint; nunca se usa para elegir hiperparámetros.
"""
from __future__ import annotations

import json
import random
import time
from pathlib import Path

import numpy as np
import torch

from .. import paths
from ..datasets.ikea_asm import TAXONOMY_VERSION, load as load_ann
from ..evaluation import metrics
from ..features.extract import ENCODERS
from ..models.heads import build, segmentation_loss
from .data import load_sequences


def seed_all(s: int):
    random.seed(s); np.random.seed(s); torch.manual_seed(s)


def median_smooth(lab: np.ndarray, k: int = 5) -> np.ndarray:
    """Posprocesado simple: moda en ventana deslizante de k pasos."""
    out = lab.copy()
    h = k // 2
    for i in range(len(lab)):
        w = lab[max(0, i - h):i + h + 1]
        out[i] = np.bincount(w).argmax()
    return out


def predict(model, x: np.ndarray) -> np.ndarray:
    model.eval()
    with torch.no_grad():
        o = model(torch.from_numpy(x.T[None]))[-1][0]  # última etapa: (C, T)
    return torch.softmax(o, 0).numpy().T  # (T, C)


def calibrate_abstention(probs, ys, min_coverage: float = 0.8) -> float:
    """Umbral de confianza elegido SOLO en validación: el mayor τ que mantiene cobertura ≥ min_coverage
    (maximiza la exactitud de lo que no se abstiene)."""
    conf = np.concatenate([p.max(1) for p in probs])
    return float(np.quantile(conf, 1 - min_coverage))


def run(encoder: str, kind: str, cfg: dict, smoke: bool = False) -> dict:
    tc = cfg["train"]
    seed_all(tc["seed"])
    classes = load_ann(paths.RAW / "action_annotations").classes
    seqs = load_sequences(encoder)
    by = {s: [v for v in seqs if seqs[v]["split"] == s] for s in ("train", "validation", "test")}
    if smoke:  # prueba de sobreajuste: 1 video, entrena y evalúa sobre el mismo
        by = {"train": by["train"][:1], "validation": by["train"][:1], "test": []}
    C, D = len(classes), ENCODERS[encoder]["dim"]
    model = build(kind, D, C)
    counts = np.bincount(np.concatenate([seqs[v]["y"] for v in by["train"]]), minlength=C) + 1
    w = torch.tensor((counts.sum() / counts) ** 0.5, dtype=torch.float32)
    w = w / w.mean()
    opt = torch.optim.Adam(model.parameters(), lr=tc["lr"], weight_decay=1e-4)
    run_dir = paths.RUNS / f"{encoder}_{kind}{'_smoke' if smoke else ''}"
    run_dir.mkdir(parents=True, exist_ok=True)
    from torch.utils.tensorboard import SummaryWriter
    tb = SummaryWriter(run_dir / "tb")
    ck = run_dir / "last.pt"
    start, best, bad, history = 0, -1.0, 0, []
    if ck.exists() and not smoke:  # reanudación
        st = torch.load(ck, weights_only=True)
        model.load_state_dict(st["model"]); opt.load_state_dict(st["opt"])
        start, best, bad = st["epoch"] + 1, st["best"], st["bad"]
    epochs = 300 if smoke else tc["epochs"]
    t0 = time.time()
    for ep in range(start, epochs):
        model.train()
        order = list(by["train"]); random.shuffle(order)
        tot = 0.0
        for v in order:
            x = torch.from_numpy(seqs[v]["x"].T[None]); y = torch.from_numpy(seqs[v]["y"][None])
            loss = segmentation_loss(model(x), y, w, lam=0.15 if kind == "mstcn" else 0.0)
            opt.zero_grad(); loss.backward(); opt.step(); tot += loss.item()
        vp = [predict(model, seqs[v]["x"]).argmax(1) for v in by["validation"]]
        vm = metrics.evaluate(vp, [seqs[v]["y"] for v in by["validation"]], cfg["features"]["stride_s"], C, classes)
        score = vm["f1@25"] + vm["accuracy"] * 100
        history.append({"epoch": ep, "loss": tot / len(order), "val_acc": vm["accuracy"],
                        "val_f1@25": vm["f1@25"], "val_edit": vm["edit"]})
        for k, val in history[-1].items():
            if k != "epoch":
                tb.add_scalar(k, val, ep)
        if score > best:
            best, bad = score, 0
            torch.save(model.state_dict(), run_dir / "best.pt")
        else:
            bad += 1
        torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "epoch": ep, "best": best,
                    "bad": bad}, ck)
        if ep % 10 == 0:
            print(f"[{encoder}/{kind}] ep {ep} loss {history[-1]['loss']:.3f} val acc "
                  f"{vm['accuracy']:.3f} F1@25 {vm['f1@25']:.1f}", flush=True)
        if bad >= (10_000 if smoke else tc["patience"]):
            break
    train_s = time.time() - t0
    model.load_state_dict(torch.load(run_dir / "best.pt", weights_only=True))
    res = {"encoder": encoder, "head": kind, "taxonomy": TAXONOMY_VERSION, "smoke": smoke,
           "epochs_run": len(history), "train_seconds": round(train_s, 1),
           "n_videos": {k: len(v) for k, v in by.items()}, "history": history}
    vprobs = [predict(model, seqs[v]["x"]) for v in by["validation"]]
    tau = calibrate_abstention(vprobs, None) if not smoke else 0.0
    res["validation"] = metrics.evaluate([p.argmax(1) for p in vprobs], [seqs[v]["y"] for v in by["validation"]],
                                         cfg["features"]["stride_s"], C, classes)
    res["abstention_threshold"] = tau
    if by["test"]:
        tprobs = [predict(model, seqs[v]["x"]) for v in by["test"]]
        ys = [seqs[v]["y"] for v in by["test"]]
        t1 = time.time(); _ = [predict(model, seqs[v]["x"]) for v in by["test"]]
        res["head_latency_ms_per_video"] = round((time.time() - t1) / len(by["test"]) * 1000, 2)
        res["test"] = metrics.evaluate([p.argmax(1) for p in tprobs], ys, cfg["features"]["stride_s"], C, classes)
        if kind == "linear":
            res["test_smoothed_k5"] = metrics.evaluate([median_smooth(p.argmax(1)) for p in tprobs], ys,
                                                       cfg["features"]["stride_s"], C, classes)
        conf = np.concatenate([p.max(1) for p in tprobs]); yp = np.concatenate([p.argmax(1) for p in tprobs])
        yt = np.concatenate(ys); keep = conf >= tau
        res["test_abstention"] = {"coverage": float(keep.mean()),
                                  "accuracy_kept": float((yp[keep] == yt[keep]).mean()) if keep.any() else None,
                                  "accuracy_abstained_would_be": float((yp[~keep] == yt[~keep]).mean()) if (~keep).any() else None}
        # Guarda el modelo listo para inferencia (fuera de Git)
        mdir = paths.MODELS / f"{encoder}_{kind}"
        mdir.mkdir(parents=True, exist_ok=True)
        torch.save(model.state_dict(), mdir / "head.pt")
        (mdir / "config.json").write_text(json.dumps({
            "model_version": f"kronos-har-{encoder}-{kind}-pilot-v0", "encoder": encoder, "head": kind,
            "encoder_revision": None, "classes": classes, "taxonomy_version": TAXONOMY_VERSION,
            "features": cfg["features"], "abstention_threshold": tau,
            "provenance": "Experimental: entrenado con 11 videos de IKEA ASM (Lack_Side_Table, dev3). "
                          "CC BY-NC 4.0: solo investigación.",
            "test_metrics": {k: res["test"][k] for k in ("accuracy", "f1@10", "f1@25", "f1@50", "edit")}},
            indent=2, ensure_ascii=False))
    (run_dir / "results.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
    print(json.dumps({k: res[k] for k in res if k not in ("history",)}, default=str)[:1500])
    return res
