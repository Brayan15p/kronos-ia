# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Entrenamiento de punta a punta con datos sintéticos: registra por época la tasa de aprendizaje,
la pérdida de entrenamiento y de validación, y la exactitud; la tasa baja con ReduceLROnPlateau."""
from types import SimpleNamespace

import numpy as np
import pytest

torch = pytest.importorskip("torch")
pytest.importorskip("tensorboard")


def _seqs(rng, n, split, D=8):
    out = {}
    for i in range(n):
        y = np.repeat([0, 1, 2, 1], 10)
        x = rng.normal(size=(len(y), D)).astype(np.float32) + np.eye(D, dtype=np.float32)[y] * 3
        out[f"{split}/{i}"] = {"x": x, "y": y, "t": np.arange(len(y)) * 0.5, "split": split}
    return out


@pytest.mark.parametrize("head", ["linear", "mstcn"])
def test_curvas_y_tasa_de_aprendizaje(tmp_path, monkeypatch, head):
    from kronos_ai import paths
    from kronos_ai.training import train
    rng = np.random.default_rng(0)
    seqs = {**_seqs(rng, 3, "train"), **_seqs(rng, 2, "validation"), **_seqs(rng, 2, "test")}
    monkeypatch.setattr(paths, "RUNS", tmp_path / "runs")
    monkeypatch.setattr(paths, "MODELS", tmp_path / "models")
    monkeypatch.setattr(train, "load_ann", lambda _: SimpleNamespace(classes=["NA", "a", "b"]))
    monkeypatch.setattr(train, "load_sequences", lambda _: seqs)
    monkeypatch.setattr(train, "enc_dim", lambda _: 8)
    cfg = {"dataset": {"furniture": ["Lack_Side_Table", "Kallax_Shelf_Drawer"], "camera": "dev3"},
           "features": {"stride_s": 0.5},
           "train": {"seed": 42, "epochs": 30, "patience": 100, "lr": 0.01, "scheduler": "plateau", "lr_patience": 2}}
    res = train.run("sintetico", head, cfg)
    h = res["history"]
    assert len(h) == 30
    for k in ("lr", "loss", "val_loss", "train_acc", "val_acc", "val_f1@50", "val_edit"):
        assert h[0][k] is not None, k
    assert h[-1]["loss"] < h[0]["loss"]                 # aprende
    assert res["lr_final"] < res["lr_initial"]          # el plateau bajó la tasa
    assert res["test"]["accuracy"] > 0.8
    assert res["furniture"] == ["Lack_Side_Table", "Kallax_Shelf_Drawer"]
    assert "cycle_time_pct_error_mean" in res["test"] and "ece" in res["test"]
