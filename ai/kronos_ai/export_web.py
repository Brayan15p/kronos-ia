# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Exporta un modelo entrenado para probarlo en Kronos (navegador): un solo archivo JSON con
la cabeza temporal en ONNX y todo lo que el navegador necesita para reproducir las características.

Solo el encoder `hands_dino` corre hoy en el navegador: DINOv2-small (Apache-2.0) sobre el recorte de
brazos y manos, igual que en `features/hands.py`. Los encoders de video (R3D-18, VideoMAE) necesitan
modelos que todavía no se ejecutan en la web.
"""
from __future__ import annotations

import base64
import io
import json
from pathlib import Path

import torch

from .features import hands
from .inference.labels_es import to_es
from .inference.pipeline import load_model

SCHEMA = "kronos-vision-modelo/1"
BROWSER_ENCODERS = {"hands_dino"}
FURNITURE_ES = {"Lack_Side_Table": "Mesa auxiliar LACK", "Lack_Coffee_Table": "Mesa de centro LACK",
                "Lack_TV_Bench": "Mueble de TV LACK", "Kallax_Shelf_Drawer": "Cajonera KALLAX"}


class _Probs(torch.nn.Module):
    """Última etapa de la cabeza → probabilidades de las C acciones (sin las salidas auxiliares)."""

    def __init__(self, head: torch.nn.Module, n_classes: int):
        super().__init__()
        self.head, self.C = head, n_classes

    def forward(self, x):  # (1, D, T) → (1, C, T)
        return torch.softmax(self.head(x)[-1][:, : self.C], 1)


def onnx_bytes(head: torch.nn.Module, dim: int, n_classes: int) -> bytes:
    buf = io.BytesIO()
    torch.onnx.export(_Probs(head.eval(), n_classes), (torch.zeros(1, dim, 40),), buf, dynamo=False,
                      input_names=["features"], output_names=["probs"], opset_version=17,
                      dynamic_axes={"features": {2: "T"}, "probs": {2: "T"}})
    return buf.getvalue()


def manifest(cfg: dict, onnx: bytes, model_id: str) -> dict:
    if cfg["encoder"] not in BROWSER_ENCODERS:
        raise SystemExit(f"El encoder «{cfg['encoder']}» todavía no corre en el navegador. "
                         "Exporta un modelo hands_dino (DINOv2 en las manos).")
    f = cfg["features"]
    furn = cfg.get("furniture") or []
    furn = [furn] if isinstance(furn, str) else list(furn)
    m = cfg.get("test_metrics") or {}
    name = " + ".join(FURNITURE_ES.get(x, x) for x in furn) or "IKEA ASM"
    return {
        "schema": SCHEMA, "id": model_id,
        "nombre": f"{name} · DINOv2 manos + {'MS-TCN++ multitarea' if cfg.get('multitask') else cfg['head']}",
        "version": cfg["model_version"], "furniture": furn,
        "encoder": cfg["encoder"], "head": cfg["head"], "multitask": bool(cfg.get("multitask")),
        "classes": [{"id": c, "es": to_es(c) or c} for c in cfg["classes"]],
        "features": {
            "backbone": "Xenova/dinov2-small", "output": "pooler", "normalize": "imagenet", "resize": "direct",
            "crop": hands.CROP, "crop_source": "pose_elbows_wrists", "pad": 0.6, "min_side": 0.25,
            "fps": f["num_frames"] / f["window_s"], "window_s": f["window_s"], "stride_s": f["stride_s"],
            "num_frames": f["num_frames"], "pool": "mean+delta"},
        "abstention_threshold": cfg.get("abstention_threshold", 0.5),
        "test_metrics": m, "provenance": cfg.get("provenance", ""),
        "license": "Pesos entrenados con IKEA ASM (CC BY-NC 4.0): solo investigación, no comercial.",
        "onnx_base64": base64.b64encode(onnx).decode(),
    }


def export(model_dir: Path, out: Path | None = None) -> Path:
    cfg, head = load_model(model_dir)
    if cfg["encoder"] not in BROWSER_ENCODERS:
        manifest(cfg, b"", model_dir.name)  # lanza el error con la explicación
    from .features.extract import dim
    onnx = onnx_bytes(head, dim(cfg["encoder"]), len(cfg["classes"]))
    out = out or model_dir / f"kronos_modelo_{model_dir.name}.json"
    out.write_text(json.dumps(manifest(cfg, onnx, model_dir.name), ensure_ascii=False))
    print(f"Modelo para la web: {out} ({out.stat().st_size / 1e6:.1f} MB)")
    return out
