# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Progreso en vivo: línea por época siempre; W&B solo con WANDB_API_KEY y sin tumbar el entrenamiento."""
import sys
import types

from kronos_ai.training import live as live_mod

ROW = {"epoch": 0, "lr": 0.01, "loss": 1.2345, "val_loss": 1.5, "train_acc": 0.5, "val_acc": 0.42,
       "val_f1@25": 30.0, "val_f1@50": 21.5, "val_edit": 40.0}


def test_linea_por_epoca_sin_wandb(monkeypatch, capsys):
    monkeypatch.delenv("WANDB_API_KEY", raising=False)
    lv = live_mod.Live("hands_dino_mstcn_mt", {}, epochs=10)
    line = lv.epoch(0, ROW)
    assert lv.wb is None
    assert "época 1/10" in line and "F1@50 val 21.5" in line and "quedan" in line
    lv.finish()  # sin W&B no hace nada


def test_run_id_estable_y_valido():
    assert live_mod.run_id("piloto", "hands_dino_mstcn_mt") == "piloto-hands-dino-mstcn-mt"


def test_wandb_registra_y_reanuda(monkeypatch):
    llamadas = {}

    class FakeRun:
        summary = {}

        def get_url(self):
            return "https://wandb.ai/x/kronos-vision/runs/piloto-a"

        def log(self, d, step):
            llamadas.setdefault("log", []).append((step, d))

        def finish(self):
            llamadas["finish"] = True

    fake = types.SimpleNamespace(init=lambda **kw: llamadas.update(init=kw) or FakeRun())
    monkeypatch.setitem(sys.modules, "wandb", fake)
    monkeypatch.setenv("WANDB_API_KEY", "x")
    monkeypatch.setenv("KRONOS_RUN", "piloto")
    lv = live_mod.Live("a", {"lr": 0.01}, epochs=5, start_epoch=2)
    lv.epoch(2, ROW)
    lv.finish({"test_f1@50": 50.0})
    assert llamadas["init"]["id"] == "piloto-a" and llamadas["init"]["resume"] == "allow"
    assert llamadas["log"][0][0] == 2 and "epoch" not in llamadas["log"][0][1]
    assert llamadas["finish"] and FakeRun.summary["test_f1@50"] == 50.0


def test_wandb_roto_no_detiene(monkeypatch):
    def boom(**_):
        raise RuntimeError("sin red")
    monkeypatch.setitem(sys.modules, "wandb", types.SimpleNamespace(init=boom))
    monkeypatch.setenv("WANDB_API_KEY", "x")
    lv = live_mod.Live("a", {}, epochs=3)
    assert lv.wb is None
    lv.epoch(0, ROW)
