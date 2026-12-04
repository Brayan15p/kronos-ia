# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
import numpy as np
import torch

from kronos_ai.evaluation import metrics
from kronos_ai.inference.pipeline import segments_from_probs
from kronos_ai.models.heads import build, segmentation_loss


def test_perfect_prediction():
    y = np.array([0, 0, 1, 1, 1, 2, 2, 0])
    r = metrics.evaluate([y], [y], 0.5, 3, ["NA", "a", "b"])
    assert r["accuracy"] == 1 and r["f1@50"] == 100 and r["edit"] == 100
    assert r["boundary_error_s_mean"] == 0 and r["duration_mae_s_matched"] == 0


def test_oversegmentation_penalized_by_edit_and_f1():
    gt = np.array([1] * 10 + [2] * 10)
    pr = np.array([1, 2] * 5 + [2] * 10)
    assert metrics.edit_score(pr, gt) < 50
    assert metrics.f1_at(pr, gt, 0.5) < 1


def test_shift_boundary_error():
    gt = np.array([1] * 10 + [2] * 10)
    pr = np.array([1] * 12 + [2] * 8)
    r = metrics.evaluate([pr], [gt], 0.5, 3, ["NA", "a", "b"])
    assert abs(r["boundary_error_s_mean"] - 0.5) < 1e-9  # 2 pasos × 0.5 s en 2 de 4 bordes


def test_mstcn_shapes_and_overfit_tiny():
    torch.manual_seed(0)
    m = build("mstcn", 8, 3)
    x = torch.randn(1, 8, 40); y = torch.tensor([[0] * 10 + [1] * 20 + [2] * 10])
    opt = torch.optim.Adam(m.parameters(), 1e-2)
    for _ in range(150):
        loss = segmentation_loss(m(x), y); opt.zero_grad(); loss.backward(); opt.step()
    m.eval()
    assert m(x).shape == (3, 1, 3, 40)
    assert (m(x)[-1].argmax(1) == y).float().mean() > 0.9


def test_segments_from_probs_and_review_flag():
    p = np.array([[0.9, 0.1], [0.8, 0.2], [0.3, 0.7], [0.45, 0.55]])
    s = segments_from_probs(p, np.array([0, .5, 1, 1.5]), 0.5, ["NA", "pick up leg"], 0.7, 1.75)  # conf media 0.625 < 0.7
    assert [x["label"] for x in s] == ["NA", "pick up leg"]
    assert s[0]["start_ms"] == 0 and s[1]["end_ms"] == 1750 and s[1]["needs_review"] is True
    assert s[1]["label_es"] == "Tomar pata"


def test_multitask_outputs_are_sliced_for_actions():
    from kronos_ai.training.train import predict
    torch.manual_seed(0)
    m = build("mstcn", 8, 3 + 4 + 2)  # 3 acciones + 4 verbos + 2 objetos
    p = predict(m, np.random.randn(20, 8).astype(np.float32), 3)
    assert p.shape == (20, 3) and np.allclose(p.sum(1), 1, atol=1e-5)
