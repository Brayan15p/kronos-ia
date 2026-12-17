# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Ver el entrenamiento en vivo.

- Siempre: una línea por época con pérdida, F1@50 de validación y tiempo restante estimado (cota superior:
  el early stopping puede terminar antes).
- Opcional: Weights & Biases si existe `WANDB_API_KEY` (gratis para uso personal). Las curvas se ven en vivo
  desde el navegador o el celular. El id de la corrida es fijo (corrida + modelo), así que al reanudar una
  sesión cortada la gráfica continúa en la misma página en vez de abrir otra.
Si W&B falla (sin red, clave mala), se avisa y el entrenamiento sigue: nunca lo detiene.
"""
from __future__ import annotations

import os
import re
import time

WANDB_PROJECT = os.environ.get("KRONOS_WANDB_PROJECT", "kronos-vision")


def _fmt_min(s: float) -> str:
    return f"{s / 60:.0f} min" if s >= 90 else f"{s:.0f} s"


def run_id(run: str, tag: str) -> str:
    """Id estable y válido para W&B (letras, números, guion)."""
    return re.sub(r"[^A-Za-z0-9-]+", "-", f"{run}-{tag}").strip("-")[:120]


class Live:
    def __init__(self, tag: str, config: dict, epochs: int, start_epoch: int = 0, enabled: bool = True):
        self.tag, self.epochs, self.start = tag, epochs, start_epoch
        self.t0 = time.time()
        self.wb = None
        self.url = None
        if not (enabled and os.environ.get("WANDB_API_KEY")):
            return
        try:
            import wandb
            run = os.environ.get("KRONOS_RUN", "kronos")
            self.wb = wandb.init(project=WANDB_PROJECT, id=run_id(run, tag), name=f"{run} · {tag}",
                                 group=run, config=config, resume="allow")
            self.url = self.wb.get_url()
            print(f"📈 En vivo: {self.url}", flush=True)
        except Exception as e:  # noqa: BLE001 — la visualización nunca debe tumbar el entrenamiento
            print(f"Aviso: Weights & Biases no disponible ({e}); se sigue sin gráficas en vivo.", flush=True)
            self.wb = None

    def epoch(self, ep: int, row: dict) -> str:
        done = ep - self.start + 1
        per = (time.time() - self.t0) / max(done, 1)
        left = per * max(self.epochs - ep - 1, 0)
        line = (f"[{self.tag}] época {ep + 1}/{self.epochs} · pérdida {row['loss']:.3f} (val {row['val_loss']:.3f}) · "
                f"exactitud val {row['val_acc'] * 100:.1f} % · F1@50 val {row['val_f1@50']:.1f} · "
                f"quedan ≤ {_fmt_min(left)}")
        print(line, flush=True)
        if self.wb is not None:
            try:
                self.wb.log({k: v for k, v in row.items() if k != "epoch"}, step=ep)
            except Exception as e:  # noqa: BLE001
                print(f"Aviso: no se pudo enviar a W&B ({e})", flush=True)
        return line

    def finish(self, summary: dict | None = None):
        if self.wb is None:
            return
        try:
            for k, v in (summary or {}).items():
                self.wb.summary[k] = v
            self.wb.finish()
        except Exception as e:  # noqa: BLE001
            print(f"Aviso: no se pudo cerrar W&B ({e})", flush=True)
