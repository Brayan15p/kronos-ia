# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Media ± desviación estándar en test por configuración, sobre las semillas ejecutadas."""
from __future__ import annotations

import json
import re

import numpy as np
import pandas as pd

from . import paths

KEYS = ["accuracy", "macro_f1_present_classes", "f1@10", "f1@25", "f1@50", "edit"]


def main():
    rows = []
    for f in paths.RUNS.glob("*/results.json"):
        if "smoke" in f.parent.name:
            continue
        r = json.loads(f.read_text())
        if "test" not in r:
            continue
        cfg = re.sub(r"_s\d+$", "", f.parent.name)
        rows.append({"config": cfg, "seed": r.get("seed", 42), **{k: r["test"][k] for k in KEYS}})
    df = pd.DataFrame(rows)
    df["accuracy"] *= 100
    df["macro_f1_present_classes"] *= 100
    g = df.groupby("config")[KEYS].agg(["mean", "std"]).round(1)
    g.insert(0, "n_seeds", df.groupby("config").seed.nunique())
    out = paths.RUNS / "seeds_summary"
    g.to_csv(f"{out}.csv")
    df.to_csv(paths.RUNS / "seeds_all.csv", index=False)
    print(g.to_string())


if __name__ == "__main__":
    main()
