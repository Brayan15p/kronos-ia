# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Cabezas sobre embeddings congelados: lineal por ventana y MS-TCN++ (Li et al., TPAMI 2020).

MS-TCN++ reimplementado desde el artículo (no se copia código de terceros): una etapa de
generación con capas de doble dilatación y varias etapas de refinamiento con dilatación creciente.
"""
from __future__ import annotations

import torch
import torch.nn.functional as F
from torch import nn


class LinearHead(nn.Module):
    def __init__(self, dim: int, n_classes: int, dropout: float = 0.3):
        super().__init__()
        self.net = nn.Sequential(nn.Dropout(dropout), nn.Linear(dim, n_classes))

    def forward(self, x):  # x: (B, D, T) → (1 etapa, B, C, T) para compartir interfaz
        return self.net(x.transpose(1, 2)).transpose(1, 2).unsqueeze(0)


class _DualDilated(nn.Module):
    def __init__(self, i: int, L: int, ch: int):
        super().__init__()
        self.a = nn.Conv1d(ch, ch, 3, padding=2 ** (L - 1 - i), dilation=2 ** (L - 1 - i))
        self.b = nn.Conv1d(ch, ch, 3, padding=2 ** i, dilation=2 ** i)
        self.fuse = nn.Conv1d(2 * ch, ch, 1)
        self.drop = nn.Dropout(0.5)

    def forward(self, x):
        return x + self.drop(F.relu(self.fuse(torch.cat([self.a(x), self.b(x)], 1))))


class _Residual(nn.Module):
    def __init__(self, d: int, ch: int):
        super().__init__()
        self.c = nn.Conv1d(ch, ch, 3, padding=d, dilation=d)
        self.o = nn.Conv1d(ch, ch, 1)
        self.drop = nn.Dropout(0.5)

    def forward(self, x):
        return x + self.drop(self.o(F.relu(self.c(x))))


class MSTCN2(nn.Module):
    def __init__(self, dim: int, n_classes: int, ch: int = 64, layers_pg: int = 8,
                 layers_r: int = 8, stages_r: int = 2):
        super().__init__()
        self.inp = nn.Conv1d(dim, ch, 1)
        self.pg = nn.ModuleList(_DualDilated(i, layers_pg, ch) for i in range(layers_pg))
        self.pg_out = nn.Conv1d(ch, n_classes, 1)
        self.refine = nn.ModuleList(nn.ModuleDict({
            "inp": nn.Conv1d(n_classes, ch, 1),
            "layers": nn.ModuleList(_Residual(2 ** i, ch) for i in range(layers_r)),
            "out": nn.Conv1d(ch, n_classes, 1)}) for _ in range(stages_r))

    def forward(self, x):  # (B, D, T) → (S, B, C, T)
        h = self.inp(x)
        for layer in self.pg:
            h = layer(h)
        out = self.pg_out(h)
        outs = [out]
        for st in self.refine:
            h = st["inp"](F.softmax(out, 1))
            for layer in st["layers"]:
                h = layer(h)
            out = st["out"](h)
            outs.append(out)
        return torch.stack(outs)


def segmentation_loss(outs, y, weight=None, lam: float = 0.15):
    """Entropía cruzada por etapa + suavizado T-MSE truncado (τ=4), como en MS-TCN."""
    loss = 0.0
    for o in outs:
        loss = loss + F.cross_entropy(o, y, weight=weight)
        if o.shape[-1] > 1:
            lp = F.log_softmax(o, 1)
            loss = loss + lam * torch.clamp((lp[..., 1:] - lp.detach()[..., :-1]) ** 2, max=16).mean()
    return loss


def build(kind: str, dim: int, n_classes: int) -> nn.Module:
    return {"linear": LinearHead, "mstcn": MSTCN2}[kind](dim, n_classes)
