# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Métricas de segmentación temporal de acciones.

- Exactitud por cuadro y F1 macro (sklearn).
- F1 segmental @k (Lea et al., 2017; implementación estándar de MS-TCN): un segmento predicho es
  TP si su IoU con un segmento real de la misma clase no usado ≥ k. El fondo se incluye solo si
  bg_class es None.
- Edit score: distancia de Levenshtein normalizada entre las secuencias de segmentos.
- Error de frontera y MAE de duración sobre segmentos emparejados (IoU ≥ 0.5).
"""
from __future__ import annotations

import numpy as np
from sklearn.metrics import confusion_matrix, f1_score, precision_recall_fscore_support


def to_segments(labels: np.ndarray, ignore: tuple = ()) -> list[tuple[int, int, int]]:
    """[(clase, inicio, fin_exclusivo)]."""
    segs, s = [], 0
    for i in range(1, len(labels) + 1):
        if i == len(labels) or labels[i] != labels[s]:
            if labels[s] not in ignore:
                segs.append((int(labels[s]), s, i))
            s = i
    return segs


def _iou(a, b):
    inter = max(0, min(a[2], b[2]) - max(a[1], b[1]))
    return inter / (max(a[2], b[2]) - min(a[1], b[1]))


def match(pred, gt, thr):
    used, pairs = set(), []
    for p in pred:
        best, bj = 0.0, -1
        for j, g in enumerate(gt):
            if j in used or g[0] != p[0]:
                continue
            v = _iou(p, g)
            if v > best:
                best, bj = v, j
        if bj >= 0 and best >= thr:
            used.add(bj)
            pairs.append((p, gt[bj]))
    return pairs


def f1_at(pred_lab, gt_lab, thr, ignore=(0,)):
    p, g = to_segments(pred_lab, ignore), to_segments(gt_lab, ignore)
    tp = len(match(p, g, thr))
    prec = tp / len(p) if p else 0.0
    rec = tp / len(g) if g else 0.0
    return 0.0 if prec + rec == 0 else 2 * prec * rec / (prec + rec)


def edit_score(pred_lab, gt_lab, ignore=(0,)):
    a = [s[0] for s in to_segments(pred_lab, ignore)]
    b = [s[0] for s in to_segments(gt_lab, ignore)]
    if not a and not b:
        return 100.0
    D = np.zeros((len(a) + 1, len(b) + 1))
    D[:, 0], D[0, :] = np.arange(len(a) + 1), np.arange(len(b) + 1)
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            D[i, j] = min(D[i - 1, j] + 1, D[i, j - 1] + 1, D[i - 1, j - 1] + (a[i - 1] != b[j - 1]))
    return (1 - D[-1, -1] / max(len(a), len(b))) * 100


def evaluate(preds: list[np.ndarray], gts: list[np.ndarray], step_s: float, n_classes: int,
             class_names: list[str]) -> dict:
    yp, yt = np.concatenate(preds), np.concatenate(gts)
    labels = list(range(n_classes))
    pr, rc, f1, sup = precision_recall_fscore_support(yt, yp, labels=labels, zero_division=0)
    bnd, dur = [], []
    for p, g in zip(preds, gts):
        for a, b in match(to_segments(p, (0,)), to_segments(g, (0,)), 0.5):
            bnd += [abs(a[1] - b[1]) * step_s, abs(a[2] - b[2]) * step_s]
            dur.append(abs((a[2] - a[1]) - (b[2] - b[1])) * step_s)
    present = [i for i in labels if sup[i] > 0]
    return {
        "n_videos": len(gts), "n_steps": int(len(yt)), "step_s": step_s,
        "accuracy": float((yp == yt).mean()),
        "macro_f1_present_classes": float(f1_score(yt, yp, labels=present, average="macro", zero_division=0)),
        **{f"f1@{int(k * 100)}": float(np.mean([f1_at(p, g, k) for p, g in zip(preds, gts)]) * 100)
           for k in (0.10, 0.25, 0.50)},
        "edit": float(np.mean([edit_score(p, g) for p, g in zip(preds, gts)])),
        "boundary_error_s_mean": float(np.mean(bnd)) if bnd else None,
        "duration_mae_s_matched": float(np.mean(dur)) if dur else None,
        "n_matched_segments": len(dur),
        "per_class": [{"class": class_names[i], "precision": float(pr[i]), "recall": float(rc[i]),
                       "f1": float(f1[i]), "support_steps": int(sup[i])} for i in labels if sup[i] > 0],
        "confusion": confusion_matrix(yt, yp, labels=present).tolist(), "confusion_labels": present,
    }
