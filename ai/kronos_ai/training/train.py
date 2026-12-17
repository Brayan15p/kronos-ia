# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Entrenamiento sobre embeddings congelados: cabeza lineal por ventana y MS-TCN++.

Reproducible (semilla), pesos de clase para el desbalance, validación separada, early stopping por
F1@25 de validación, checkpoints reanudables, TensorBoard, Weights & Biases opcional (ver live.py) y métricas por época.
Por época se registra: tasa de aprendizaje, pérdida (error) de entrenamiento y de validación,
exactitud de entrenamiento y validación, F1@25, F1@50 y Edit de validación. La tasa de aprendizaje
baja a la mitad cuando la validación deja de mejorar (ReduceLROnPlateau, configurable). El test oficial se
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
from ..datasets.ikea_asm import TAXONOMY_VERSION, load as load_ann, verb_object_map
from ..evaluation import metrics
from ..features.extract import dim as enc_dim
from ..models.heads import build, segmentation_loss
from .data import load_sequences
from .live import Live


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


def predict(model, x: np.ndarray, n_classes: int | None = None) -> np.ndarray:
    """Probabilidades de ACCIÓN (T, C). En multitarea, las salidas extra (verbo, objeto) se ignoran."""
    model.eval()
    with torch.no_grad():
        o = model(torch.from_numpy(x.T[None]))[-1][0]  # última etapa: (C[+V+O], T)
    o = o[:n_classes] if n_classes else o
    return torch.softmax(o, 0).numpy().T


def calibrate_abstention(probs, ys, min_coverage: float = 0.8) -> float:
    """Umbral de confianza elegido SOLO en validación: el mayor τ que mantiene cobertura ≥ min_coverage
    (maximiza la exactitud de lo que no se abstiene)."""
    conf = np.concatenate([p.max(1) for p in probs])
    return float(np.quantile(conf, 1 - min_coverage))


def eval_loss(model, seqs, ids, C, w, kind) -> float | None:
    """Pérdida (error) de validación con la misma función que el entrenamiento, sin gradiente."""
    if not ids:
        return None
    model.eval()
    tot = 0.0
    with torch.no_grad():
        for v in ids:
            outs = model(torch.from_numpy(seqs[v]["x"].T[None]))
            tot += segmentation_loss(outs[:, :, :C], torch.from_numpy(seqs[v]["y"][None]), w,
                                     lam=0.15 if kind == "mstcn" else 0.0).item()
    return tot / len(ids)


def split_acc(model, seqs, ids, C) -> float | None:
    if not ids:
        return None
    yp = np.concatenate([predict(model, seqs[v]["x"], C).argmax(1) for v in ids])
    yt = np.concatenate([seqs[v]["y"] for v in ids])
    return float((yp == yt).mean())


def run(encoder: str, kind: str, cfg: dict, smoke: bool = False, multitask: bool = False) -> dict:
    tc = cfg["train"]
    seed_all(tc["seed"])
    classes = load_ann(paths.RAW / "action_annotations").classes
    seqs = load_sequences(encoder)
    by = {s: [v for v in seqs if seqs[v]["split"] == s] for s in ("train", "validation", "test")}
    if smoke:  # prueba de sobreajuste: 1 video, entrena y evalúa sobre el mismo
        by = {"train": by["train"][:1], "validation": by["train"][:1], "test": []}
    C, D = len(classes), enc_dim(encoder)
    vo = verb_object_map(paths.RAW / "action_annotations", classes) if multitask else None
    V, O = (len(vo["verbs"]), len(vo["objects"])) if vo else (0, 0)
    c2v = torch.tensor([a for a, _ in vo["class_to_vo"]]) if vo else None
    c2o = torch.tensor([b for _, b in vo["class_to_vo"]]) if vo else None
    model = build(kind, D, C + V + O)
    counts = np.bincount(np.concatenate([seqs[v]["y"] for v in by["train"]]), minlength=C) + 1
    w = torch.tensor((counts.sum() / counts) ** 0.5, dtype=torch.float32)
    w = w / w.mean()
    opt = torch.optim.Adam(model.parameters(), lr=tc["lr"], weight_decay=tc.get("weight_decay", 1e-4))
    sched = (torch.optim.lr_scheduler.ReduceLROnPlateau(opt, mode="max", factor=0.5,
                                                        patience=tc.get("lr_patience", 8), min_lr=1e-5)
             if tc.get("scheduler", "plateau") == "plateau" else None)
    tag = f"{encoder}_{kind}{'_mt' if multitask else ''}"
    if tc["seed"] != 42:  # corridas extra de varianza: no reemplazan el modelo principal
        tag += f"_s{tc['seed']}"
    run_dir = paths.RUNS / f"{tag}{'_smoke' if smoke else ''}"
    run_dir.mkdir(parents=True, exist_ok=True)
    from torch.utils.tensorboard import SummaryWriter
    tb = SummaryWriter(run_dir / "tb")
    ck = run_dir / "last.pt"
    start, best, bad, history = 0, -1.0, 0, []
    if ck.exists() and not smoke:  # reanudación
        st = torch.load(ck, weights_only=True)
        model.load_state_dict(st["model"]); opt.load_state_dict(st["opt"])
        start, best, bad = st["epoch"] + 1, st["best"], st["bad"]
        history = st.get("history", [])
        if sched is not None and "sched" in st:
            sched.load_state_dict(st["sched"])
    epochs = 300 if smoke else tc["epochs"]
    live = Live(tag + ("_smoke" if smoke else ""), {"encoder": encoder, "head": kind, "multitask": multitask, **tc,
                                                     "furniture": cfg["dataset"]["furniture"]},
                epochs, start_epoch=start, enabled=not smoke)
    t0 = time.time()
    for ep in range(start, epochs):
        model.train()
        order = list(by["train"]); random.shuffle(order)
        tot = 0.0
        for v in order:
            x = torch.from_numpy(seqs[v]["x"].T[None]); y = torch.from_numpy(seqs[v]["y"][None])
            outs = model(x)
            lam = 0.15 if kind == "mstcn" else 0.0
            loss = segmentation_loss(outs[:, :, :C], y, w, lam=lam)
            if multitask:  # tareas auxiliares con las anotaciones verbo+objeto de la base oficial
                loss = loss + 0.5 * (segmentation_loss(outs[:, :, C:C + V], c2v[y], lam=0.0)
                                     + segmentation_loss(outs[:, :, C + V:], c2o[y], lam=0.0))
            opt.zero_grad(); loss.backward(); opt.step(); tot += loss.item()
        lr_now = opt.param_groups[0]["lr"]
        vp = [predict(model, seqs[v]["x"], C).argmax(1) for v in by["validation"]]
        vm = metrics.evaluate(vp, [seqs[v]["y"] for v in by["validation"]], cfg["features"]["stride_s"], C, classes)
        score = vm["f1@25"] + vm["accuracy"] * 100
        history.append({"epoch": ep, "lr": lr_now, "loss": tot / len(order),
                        "val_loss": eval_loss(model, seqs, by["validation"], C, w, kind),
                        "train_acc": split_acc(model, seqs, by["train"], C),
                        "val_acc": vm["accuracy"], "val_f1@25": vm["f1@25"], "val_f1@50": vm["f1@50"],
                        "val_edit": vm["edit"]})
        if sched is not None:
            sched.step(score)
        for k, val in history[-1].items():
            if k != "epoch":
                tb.add_scalar(k, val, ep)
        if score > best:
            best, bad = score, 0
            torch.save(model.state_dict(), run_dir / "best.pt")
        else:
            bad += 1
        torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "epoch": ep, "best": best,
                    "bad": bad, "history": history,
                    "sched": sched.state_dict() if sched is not None else None}, ck)
        if not smoke or ep % 50 == 0:
            live.epoch(ep, history[-1])
        if bad >= (10_000 if smoke else tc["patience"]):
            break
    train_s = time.time() - t0
    model.load_state_dict(torch.load(run_dir / "best.pt", weights_only=True))
    res = {"encoder": encoder, "head": kind, "multitask": multitask,
           "verb_object": {"verbs": vo["verbs"], "objects": vo["objects"]} if vo else None, "taxonomy": TAXONOMY_VERSION, "smoke": smoke,
           "epochs_run": len(history), "train_seconds": round(train_s, 1),
           "lr_initial": tc["lr"], "lr_final": opt.param_groups[0]["lr"],
           "scheduler": tc.get("scheduler", "plateau"),
           "best_epoch": int(np.argmax([h["val_f1@25"] + h["val_acc"] * 100 for h in history])) if history else None,
           "furniture": cfg["dataset"]["furniture"],
           "n_videos": {k: len(v) for k, v in by.items()}, "history": history}
    vprobs = [predict(model, seqs[v]["x"], C) for v in by["validation"]]
    tau = calibrate_abstention(vprobs, None) if not smoke else 0.0
    res["validation"] = metrics.evaluate([p.argmax(1) for p in vprobs], [seqs[v]["y"] for v in by["validation"]],
                                         cfg["features"]["stride_s"], C, classes, probs=vprobs)
    res["abstention_threshold"] = tau
    res["seed"] = tc["seed"]
    if by["test"]:
        tprobs = [predict(model, seqs[v]["x"], C) for v in by["test"]]
        ys = [seqs[v]["y"] for v in by["test"]]
        t1 = time.time(); _ = [predict(model, seqs[v]["x"], C) for v in by["test"]]
        res["head_latency_ms_per_video"] = round((time.time() - t1) / len(by["test"]) * 1000, 2)
        res["test"] = metrics.evaluate([p.argmax(1) for p in tprobs], ys, cfg["features"]["stride_s"], C, classes,
                                       probs=tprobs)
        if kind == "linear":
            res["test_smoothed_k5"] = metrics.evaluate([median_smooth(p.argmax(1)) for p in tprobs], ys,
                                                       cfg["features"]["stride_s"], C, classes)
        conf = np.concatenate([p.max(1) for p in tprobs]); yp = np.concatenate([p.argmax(1) for p in tprobs])
        yt = np.concatenate(ys); keep = conf >= tau
        res["test_abstention"] = {"coverage": float(keep.mean()),
                                  "accuracy_kept": float((yp[keep] == yt[keep]).mean()) if keep.any() else None,
                                  "accuracy_abstained_would_be": float((yp[~keep] == yt[~keep]).mean()) if (~keep).any() else None}
        # Guarda el modelo listo para inferencia (fuera de Git)
        mdir = paths.MODELS / tag
        mdir.mkdir(parents=True, exist_ok=True)
        torch.save(model.state_dict(), mdir / "head.pt")
        (mdir / "config.json").write_text(json.dumps({
            "model_version": f"kronos-har-{tag.replace('_', '-')}-pilot-v0", "encoder": encoder, "head": kind,
            "furniture": cfg["dataset"]["furniture"],
            "n_outputs": C + V + O, "multitask": multitask,
            "encoder_revision": None, "classes": classes, "taxonomy_version": TAXONOMY_VERSION,
            "features": cfg["features"], "abstention_threshold": tau,
            "provenance": f"Experimental: IKEA ASM ({cfg['dataset']['furniture']}, {cfg['dataset']['camera']}), "
                          f"{len(by['train'])} videos de entrenamiento. CC BY-NC 4.0: solo investigación.",
            "test_metrics": {k: res["test"][k] for k in ("accuracy", "f1@10", "f1@25", "f1@50", "edit")}},
            indent=2, ensure_ascii=False))
    (run_dir / "results.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
    if "test" in res:
        live.finish({f"test_{k}": res["test"][k] for k in ("accuracy", "f1@10", "f1@25", "f1@50", "edit")})
    else:
        live.finish()
    print(json.dumps({k: res[k] for k in res if k not in ("history",)}, default=str)[:1500])
    return res
