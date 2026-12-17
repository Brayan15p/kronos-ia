# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Agrega los results.json de cada experimento en una tabla comparable (JSON + CSV + gráfico).
Solo reporta lo que se ejecutó; lo demás aparece como NO EJECUTADO."""
from __future__ import annotations

import json

import pandas as pd

from . import paths

EXPERIMENTS = [(e, h) for e in ("r3d_18", "videomae", "dinov2", "hands_dino") for h in ("linear", "mstcn")]
EXPERIMENTS += [("hands_dino", "mstcn_mt")]  # cadena recomendada: manos + MS-TCN++ multitarea (verbo/objeto)
# Modo «mejorado» del notebook: solo se reportan si se ejecutaron (no ensucian la tabla con «no ejecutado»).
OPTIONAL = [(e, "mstcn_mt") for e in ("hands_dino+pose", "hands_vjepa2", "hands_vjepa2+hands_dino+pose")]


def experiments() -> list[tuple[str, str]]:
    return EXPERIMENTS + [(e, h) for e, h in OPTIONAL if (paths.RUNS / f"{e}_{h}" / "results.json").exists()]
WEB_FILE = "kronos_vision_resultados.json"  # se carga en Kronos → Vision AI → «Cargar resultados»
KEYS = ["accuracy", "balanced_accuracy", "macro_f1_present_classes", "cohen_kappa",
        "f1@10", "f1@25", "f1@50", "segment_precision@50", "segment_recall@50", "edit",
        "oversegmentation_ratio", "boundary_hit_rate_1s", "boundary_error_s_mean", "duration_mae_s_matched",
        "cycle_time_pct_error_mean", "operation_time_pct_error_median", "ece", "aurc"]

# Metas de éxito para usar el modelo en estudio de tiempos (propuestas; ajustar con el cliente).
# (métrica, comparación, umbral, por qué importa)
SUCCESS_TARGETS = [
    ("f1@50", ">=", 60.0, "operaciones bien encontradas y bien cortadas"),
    ("edit", ">=", 70.0, "el orden de las operaciones es el correcto"),
    ("boundary_hit_rate_1s", ">=", 70.0, "el corte cae a ±1 s de donde lo pondría el analista"),
    ("oversegmentation_ratio", "between", (0.8, 1.25), "ni parte operaciones ni las junta"),
    ("cycle_time_pct_error_mean", "<=", 10.0, "tiempo de ciclo con error ≤ 10 %"),
    ("operation_time_pct_error_median", "<=", 15.0, "tiempo por operación con error ≤ 15 %"),
    ("ece", "<=", 0.10, "la confianza que muestra es creíble"),
]


def passes(value, op, thr) -> bool | None:
    if value is None or value != value:  # None o NaN
        return None
    if op == "between":
        return thr[0] <= value <= thr[1]
    return value >= thr if op == ">=" else value <= thr


def scorecard(row: dict) -> dict:
    return {f"meta_{k}": passes(row.get(k), op, thr) for k, op, thr, _ in SUCCESS_TARGETS}


def web_summary(rows: list[dict]) -> dict:
    """Todo lo que la pantalla de Vision AI muestra: métricas de test, metas y curvas por época."""
    exps = []
    for enc, head in experiments():
        f = paths.RUNS / f"{enc}_{head}" / "results.json"
        if not f.exists():
            exps.append({"id": f"{enc}+{head}", "encoder": enc, "head": head, "status": "no_ejecutado"})
            continue
        r = json.loads(f.read_text())
        t = r.get("test", {})
        exps.append({
            "id": f"{enc}+{head}", "encoder": enc, "head": head, "status": "ejecutado",
            "multitask": r.get("multitask", False), "seed": r.get("seed"),
            "furniture": r.get("furniture"), "n_videos": r.get("n_videos"),
            "epochs_run": r.get("epochs_run"), "best_epoch": r.get("best_epoch"),
            "train_seconds": r.get("train_seconds"),
            "lr_initial": r.get("lr_initial"), "lr_final": r.get("lr_final"), "scheduler": r.get("scheduler"),
            "test": {k: t.get(k) for k in KEYS},
            "per_class": t.get("per_class", []), "operation_time": t.get("operation_time", []),
            "abstention": r.get("test_abstention"),
            "metas": scorecard(t),
            "history": r.get("history", []),
        })
    return {"schema": "kronos-vision-resultados/1", "run": paths.DATA_ROOT.name,
            "generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
            "targets": [{"metric": k, "op": op, "threshold": thr, "why": why} for k, op, thr, why in SUCCESS_TARGETS],
            "experiments": exps}


def main():
    rows = []
    for enc, head in experiments():
        f = paths.RUNS / f"{enc}_{head}" / "results.json"
        if not f.exists():
            rows.append({"experiment": f"{enc}+{head}", "status": "NO EJECUTADO"})
            continue
        r = json.loads(f.read_text())
        rows.append({"experiment": f"{enc}+{head}", "status": "ejecutado",
                     **{k: r["test"].get(k) for k in KEYS}, "train_s": r["train_seconds"],
                     "epochs": r["epochs_run"], **{f"abst_{k}": v for k, v in r["test_abstention"].items()}})
        if "test_smoothed_k5" in r:
            rows.append({"experiment": f"{enc}+{head}+moda5", "status": "ejecutado",
                         **{k: r["test_smoothed_k5"].get(k) for k in KEYS}})
    rows = [{**r, **scorecard(r)} if r["status"] == "ejecutado" else r for r in rows]
    for r in rows:
        if r["status"] == "ejecutado":
            r["metas_cumplidas"] = f"{sum(v is True for k, v in r.items() if k.startswith('meta_'))}/{len(SUCCESS_TARGETS)}"
    df = pd.DataFrame(rows)
    out = paths.RUNS / "comparison"
    df.to_csv(f"{out}.csv", index=False)
    out.with_suffix(".json").write_text(df.to_json(orient="records", indent=2, force_ascii=False))
    ok = df[df.status == "ejecutado"]
    if len(ok):
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        ax = ok.set_index("experiment")[["accuracy", "f1@10", "f1@25", "f1@50", "edit"]].assign(
            accuracy=lambda d: d.accuracy * 100).plot.bar(figsize=(9, 4), rot=20)
        ax.set_ylabel("%"); ax.set_title(f"IKEA ASM — test oficial ({paths.DATA_ROOT.name})")
        plt.tight_layout(); plt.savefig(f"{out}.png", dpi=120)
    print(df.to_string(index=False))
    (paths.RUNS / WEB_FILE).write_text(json.dumps(web_summary(rows), indent=1, ensure_ascii=False, default=str))
    print(f"\nPara la web: {paths.RUNS / WEB_FILE}")
    print("\nMetas de éxito:")
    for k, op, thr, why in SUCCESS_TARGETS:
        print(f"  {k} {op} {thr}: {why}")


if __name__ == "__main__":
    main()
