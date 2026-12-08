# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Métricas de éxito para estudio de tiempos: tiempos por operación, ciclo, fronteras y calibración."""
import numpy as np

from kronos_ai.evaluation import metrics

N = ["NA", "a", "b"]


def test_perfecto_da_cero_error_de_tiempo():
    y = np.array([0, 1, 1, 1, 2, 2, 0])
    r = metrics.evaluate([y], [y], 0.5, 3, N)
    assert r["cycle_time_abs_error_s_mean"] == 0
    assert r["operation_time_pct_error_median"] == 0
    assert r["boundary_hit_rate_1s"] == 100 and r["oversegmentation_ratio"] == 1
    assert r["segment_precision@50"] == r["segment_recall@50"] == 100
    assert r["cohen_kappa"] == 1


def test_tiempo_por_operacion_y_ciclo():
    gt = np.array([1] * 10 + [2] * 10)  # a = 5 s, b = 5 s
    pr = np.array([1] * 12 + [2] * 8)   # a = 6 s, b = 4 s → cada una ±20 %
    r = metrics.evaluate([pr], [gt], 0.5, 3, N)
    ops = {o["class"]: o for o in r["operation_time"]}
    assert ops["a"]["abs_error_s"] == 1 and abs(ops["a"]["pct_error"] - 20) < 1e-9
    assert r["cycle_time_abs_error_s_mean"] == 0  # el ciclo total coincide aunque se corra el corte
    assert r["boundary_hit_rate_1s"] == 100     # corte desplazado 1 s: dentro de la tolerancia


def test_sobresegmentacion_se_ve():
    gt = np.array([1] * 20)
    pr = np.array([1, 1, 2, 2] * 5)
    r = metrics.evaluate([pr], [gt], 0.5, 3, N)
    assert r["oversegmentation_ratio"] == 10


def test_calibracion_y_cobertura():
    y = np.array([1, 1, 2, 2])
    probs = np.array([[0, .9, .1], [0, .6, .4], [0, .2, .8], [0, .7, .3]])  # el último se equivoca con 0,7
    r = metrics.evaluate([probs.argmax(1)], [y], 0.5, 3, N, probs=[probs])
    assert r["accuracy_at_coverage_50"] == 1.0      # los dos más confiados aciertan
    assert r["accuracy_at_coverage_100"] == 0.75
    assert 0 <= r["ece"] <= 1 and r["aurc"] > 0


def test_tarjeta_de_metas():
    from kronos_ai import report
    fila = {"f1@50": 65.0, "edit": 50.0, "oversegmentation_ratio": 1.0, "ece": None}
    t = report.scorecard(fila)
    assert t["meta_f1@50"] is True and t["meta_edit"] is False
    assert t["meta_oversegmentation_ratio"] is True and t["meta_ece"] is None


def test_resumen_para_la_web(tmp_path, monkeypatch):
    import json
    from kronos_ai import paths, report
    monkeypatch.setattr(paths, "RUNS", tmp_path)
    d = tmp_path / "hands_dino_mstcn_mt"; d.mkdir()
    hist = [{"epoch": 0, "lr": 1e-3, "loss": 2.0, "val_loss": 2.1, "train_acc": .4, "val_acc": .35,
             "val_f1@25": 20.0, "val_f1@50": 10.0, "val_edit": 30.0}]
    (d / "results.json").write_text(json.dumps({"test": {"f1@50": 61.0, "edit": 72.0}, "history": hist,
                                                 "multitask": True, "lr_initial": 1e-3, "lr_final": 5e-4}))
    out = report.web_summary([])
    e = {x["id"]: x for x in out["experiments"]}
    assert e["hands_dino+mstcn_mt"]["status"] == "ejecutado"
    assert e["hands_dino+mstcn_mt"]["history"][0]["val_loss"] == 2.1
    assert e["hands_dino+mstcn_mt"]["metas"]["meta_f1@50"] is True
    assert e["r3d_18+linear"]["status"] == "no_ejecutado"
    assert out["schema"] == "kronos-vision-resultados/1"
