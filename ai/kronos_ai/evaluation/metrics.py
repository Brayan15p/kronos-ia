# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Métricas de segmentación temporal de acciones.

- Exactitud por cuadro y F1 macro (sklearn).
- F1 segmental @k (Lea et al., 2017; implementación estándar de MS-TCN): un segmento predicho es
  TP si su IoU con un segmento real de la misma clase no usado ≥ k. El fondo se incluye solo si
  bg_class es None.
- Edit score: distancia de Levenshtein normalizada entre las secuencias de segmentos.
- Error de frontera y MAE de duración sobre segmentos emparejados (IoU ≥ 0.5).

Métricas de éxito para estudio de tiempos (lo que el cliente usa del modelo):
- Error de tiempo por operación: |tiempo total predicho − real| de cada clase, en s y en %.
- Error de tiempo de ciclo: |tiempo productivo predicho − real| por video (todo lo que no es fondo).
- Tasa de acierto de fronteras a ±1 s y ±2 s (¿el corte cae donde el analista lo pondría?).
- Sobre/subsegmentación: segmentos predichos ÷ reales (1,0 = ideal).
- Precisión y recall segmentales @50, exactitud balanceada, F1 ponderado y kappa de Cohen.
Con probabilidades (opcional): ECE (calibración: ¿la confianza dice la verdad?) y la curva
riesgo-cobertura (exactitud si el modelo solo responde cuando su confianza supera un umbral).
"""
from __future__ import annotations

import numpy as np
from sklearn.metrics import (balanced_accuracy_score, cohen_kappa_score, confusion_matrix, f1_score,
                             precision_recall_fscore_support)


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


def segment_pr_at(pred_lab, gt_lab, thr, ignore=(0,)) -> tuple[int, int, int]:
    """(TP, nº predichos, nº reales) para sumar entre videos."""
    p, g = to_segments(pred_lab, ignore), to_segments(gt_lab, ignore)
    return len(match(p, g, thr)), len(p), len(g)


def boundary_hit_rate(pred_lab, gt_lab, tol_steps: int) -> tuple[int, int]:
    """(fronteras reales con una predicha a ≤ tol pasos, fronteras reales)."""
    bp = np.flatnonzero(np.diff(pred_lab) != 0) + 1
    bg = np.flatnonzero(np.diff(gt_lab) != 0) + 1
    if not len(bg):
        return 0, 0
    if not len(bp):
        return 0, len(bg)
    return int(sum(np.abs(bp - b).min() <= tol_steps for b in bg)), len(bg)


def time_per_class(preds, gts, step_s: float, labels: list[int], class_names: list[str],
                   ignore=(0,)) -> list[dict]:
    """Tiempo total por operación (sumado en todos los videos): real vs. predicho."""
    out = []
    for c in labels:
        if c in ignore:
            continue
        real = sum(int((g == c).sum()) for g in gts) * step_s
        pred = sum(int((p == c).sum()) for p in preds) * step_s
        if real == 0 and pred == 0:
            continue
        out.append({"class": class_names[c], "real_s": real, "pred_s": pred, "abs_error_s": abs(pred - real),
                    "pct_error": abs(pred - real) / real * 100 if real else None})
    return out


def expected_calibration_error(conf: np.ndarray, correct: np.ndarray, n_bins: int = 10) -> float:
    edges = np.linspace(0, 1, n_bins + 1)
    ece = 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            ece += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(ece)


def risk_coverage(conf: np.ndarray, correct: np.ndarray) -> dict:
    """Exactitud al responder solo el X % más confiado, y el área bajo la curva riesgo-cobertura (AURC,
    menor es mejor)."""
    order = np.argsort(-conf)
    acc_at = np.cumsum(correct[order]) / np.arange(1, len(order) + 1)
    pick = {f"accuracy_at_coverage_{k}": float(acc_at[max(0, int(np.ceil(len(order) * k / 100)) - 1)])
            for k in (50, 80, 90, 100)}
    return {**pick, "aurc": float(np.mean(1 - acc_at))}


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
             class_names: list[str], probs: list[np.ndarray] | None = None) -> dict:
    yp, yt = np.concatenate(preds), np.concatenate(gts)
    labels = list(range(n_classes))
    pr, rc, f1, sup = precision_recall_fscore_support(yt, yp, labels=labels, zero_division=0)
    bnd, dur = [], []
    for p, g in zip(preds, gts):
        for a, b in match(to_segments(p, (0,)), to_segments(g, (0,)), 0.5):
            bnd += [abs(a[1] - b[1]) * step_s, abs(a[2] - b[2]) * step_s]
            dur.append(abs((a[2] - a[1]) - (b[2] - b[1])) * step_s)
    present = [i for i in labels if sup[i] > 0]
    tp, n_p, n_g = map(sum, zip(*[segment_pr_at(p, g, 0.5) for p, g in zip(preds, gts)]))
    hits = {tol: tuple(map(sum, zip(*[boundary_hit_rate(p, g, round(tol / step_s)) for p, g in zip(preds, gts)])))
            for tol in (1, 2)}
    cyc = [abs(int((p != 0).sum()) - int((g != 0).sum())) * step_s for p, g in zip(preds, gts)]
    cyc_real = [int((g != 0).sum()) * step_s for g in gts]
    per_op = time_per_class(preds, gts, step_s, labels, class_names)
    pct = [o["pct_error"] for o in per_op if o["pct_error"] is not None]
    success = {
        "balanced_accuracy": float(balanced_accuracy_score(yt, yp)),
        "weighted_f1": float(f1_score(yt, yp, labels=present, average="weighted", zero_division=0)),
        "cohen_kappa": float(cohen_kappa_score(yt, yp)),
        "segment_precision@50": tp / n_p * 100 if n_p else 0.0,
        "segment_recall@50": tp / n_g * 100 if n_g else 0.0,
        "n_pred_segments": int(n_p), "n_gt_segments": int(n_g),
        "oversegmentation_ratio": n_p / n_g if n_g else None,
        "boundary_hit_rate_1s": hits[1][0] / hits[1][1] * 100 if hits[1][1] else None,
        "boundary_hit_rate_2s": hits[2][0] / hits[2][1] * 100 if hits[2][1] else None,
        "cycle_time_abs_error_s_mean": float(np.mean(cyc)),
        "cycle_time_pct_error_mean": float(np.mean([e / r * 100 for e, r in zip(cyc, cyc_real) if r])) if any(cyc_real) else None,
        "operation_time_pct_error_median": float(np.median(pct)) if pct else None,
        "operation_time": per_op,
    }
    if probs is not None:
        conf = np.concatenate([q.max(1) for q in probs])
        correct = (np.concatenate([q.argmax(1) for q in probs]) == yt).astype(float)
        success["ece"] = expected_calibration_error(conf, correct)
        success.update(risk_coverage(conf, correct))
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
        **success,
    }
