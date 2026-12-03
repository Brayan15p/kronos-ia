# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Piezas compartidas: mapeo de pose, mapeo de acciones a therbligs, dataset y modelo.

Uso de investigación (semillero). IKEA ASM es CC BY-NC-SA: no usar en producción comercial.
"""
from __future__ import annotations

import numpy as np
import torch
from torch import nn

# --- Pose: OpenPose BODY_25 (IKEA ASM) -> índices de MediaPipe Pose (Kronos) -------------
# Solo los puntos que existen en ambos esquemas. Orden = orden de entrada del modelo.
# (nombre, índice BODY_25, índice MediaPipe)
JOINTS = [
    ("nariz", 0, 0),
    ("hombro_der", 2, 12), ("codo_der", 3, 14), ("muneca_der", 4, 16),
    ("hombro_izq", 5, 11), ("codo_izq", 6, 13), ("muneca_izq", 7, 15),
    ("cadera_der", 9, 24), ("rodilla_der", 10, 26), ("tobillo_der", 11, 28),
    ("cadera_izq", 12, 23), ("rodilla_izq", 13, 25), ("tobillo_izq", 14, 27),
    ("ojo_der", 15, 5), ("ojo_izq", 16, 2), ("oreja_der", 17, 8), ("oreja_izq", 18, 7),
]
N_JOINTS = len(JOINTS)
BODY25_IDX = [j[1] for j in JOINTS]
MEDIAPIPE_IDX = [j[2] for j in JOINTS]  # el navegador debe usar este orden
FEATS = N_JOINTS * 3  # x, y, confianza/visibilidad

# --- Acciones IKEA ASM -> therbligs de Kronos --------------------------------------------
THERBLIGS = ["alcanzar", "agarrar", "mover", "ensamblar", "posicionar", "soltar",
             "inspeccionar", "esperar", "otro"]


def to_therblig(action: str) -> str:
    """Agrupa las ~33 acciones atómicas de IKEA ASM en therbligs por palabras clave."""
    a = action.lower()
    rules = [
        (("pick up",), "agarrar"),
        (("put down", "lay down", "drop"), "soltar"),
        (("spin", "screw", "attach", "insert", "push", "tighten"), "ensamblar"),
        (("align", "position", "flip", "rotate", "turn"), "posicionar"),
        (("slide", "carry", "move", "lift"), "mover"),
        (("reach",), "alcanzar"),
        (("inspect", "check", "read", "look"), "inspeccionar"),
        (("na", "none", "other"), "esperar"),
    ]
    for keys, t in rules:
        if any(k in a for k in keys):
            return t
    return "otro"


def normalize(seq: np.ndarray) -> np.ndarray:
    """seq: (T, N_JOINTS, 3). Centra en la cadera y escala por el ancho de hombros,
    igual que debe hacerse en el navegador para que el modelo sea invariante a la cámara."""
    seq = seq.astype(np.float32).copy()
    hips = seq[:, [7, 10], :2].mean(axis=1, keepdims=True)
    sh = np.linalg.norm(seq[:, 1, :2] - seq[:, 4, :2], axis=-1).mean()
    seq[..., :2] = (seq[..., :2] - hips) / max(float(sh), 1e-3)
    return seq


class WindowDataset(torch.utils.data.Dataset):
    """Ventanas de pose (T, FEATS) con etiqueta therblig."""

    def __init__(self, X: np.ndarray, y: np.ndarray):
        self.X = torch.from_numpy(X.reshape(len(X), X.shape[1], -1)).float()
        self.y = torch.from_numpy(y).long()

    def __len__(self):
        return len(self.y)

    def __getitem__(self, i):
        return self.X[i], self.y[i]


class ActionNet(nn.Module):
    """TCN ligero (~100k parámetros): cabe en el navegador vía ONNX Runtime Web."""

    def __init__(self, feats: int = FEATS, n_classes: int = len(THERBLIGS), h: int = 96):
        super().__init__()
        layers, c = [], feats
        for d in (1, 2, 4):
            layers += [nn.Conv1d(c, h, 3, padding=d, dilation=d), nn.BatchNorm1d(h), nn.ReLU(),
                       nn.Dropout(0.2)]
            c = h
        self.tcn = nn.Sequential(*layers)
        self.head = nn.Linear(h, n_classes)

    def forward(self, x):  # x: (B, T, FEATS)
        z = self.tcn(x.transpose(1, 2)).mean(dim=2)
        return self.head(z)
