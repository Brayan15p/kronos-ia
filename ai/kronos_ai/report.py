# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Agrega los results.json de cada experimento en una tabla comparable (JSON + CSV + gráfico).
Solo reporta lo que se ejecutó; lo demás aparece como NO EJECUTADO."""
from __future__ import annotations

import json

import pandas as pd

from . import paths

EXPERIMENTS = [("r3d_18", "linear"), ("r3d_18", "mstcn"), ("videomae", "linear"), ("videomae", "mstcn")]
KEYS = ["accuracy", "macro_f1_present_classes", "f1@10", "f1@25", "f1@50", "edit",
        "boundary_error_s_mean", "duration_mae_s_matched"]


def main():
    rows = []
    for enc, head in EXPERIMENTS:
        f = paths.RUNS / f"{enc}_{head}" / "results.json"
        if not f.exists():
            rows.append({"experiment": f"{enc}+{head}", "status": "NO EJECUTADO"})
            continue
        r = json.loads(f.read_text())
        rows.append({"experiment": f"{enc}+{head}", "status": "ejecutado",
                     **{k: r["test"][k] for k in KEYS}, "train_s": r["train_seconds"],
                     "epochs": r["epochs_run"], **{f"abst_{k}": v for k, v in r["test_abstention"].items()}})
        if "test_smoothed_k5" in r:
            rows.append({"experiment": f"{enc}+{head}+moda5", "status": "ejecutado",
                         **{k: r["test_smoothed_k5"][k] for k in KEYS}})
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
        ax.set_ylabel("%"); ax.set_title("IKEA ASM piloto (Lack_Side_Table, dev3) — test oficial, 6 videos")
        plt.tight_layout(); plt.savefig(f"{out}.png", dpi=120)
    print(df.to_string(index=False))


if __name__ == "__main__":
    main()
