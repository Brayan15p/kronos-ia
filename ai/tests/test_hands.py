# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Foveación en manos: geometría de la caja y normalización de la pose (datos SINTÉTICOS)."""
import numpy as np

from kronos_ai.features.hands import L_SH, R_SH, hand_box, pose_features


def test_hand_box_is_square_inside_image_and_contains_hands():
    pts = np.array([[600, 300], [700, 340], [650, 320], [620, 310]], float)
    xs, ys, side = hand_box(pts, 854, 480)
    assert 0 <= xs and xs + side <= 854 and 0 <= ys and ys + side <= 480
    assert (pts[:, 0] >= xs).all() and (pts[:, 0] <= xs + side).all()
    assert (pts[:, 1] >= ys).all() and (pts[:, 1] <= ys + side).all()
    assert side >= 0.25 * 480  # tamaño mínimo para no recortar solo un dedo


def test_hand_box_clamps_at_border():
    xs, ys, side = hand_box(np.array([[5, 5], [10, 12]], float), 854, 480)
    assert xs == 0 and ys == 0 and side >= 120


def test_pose_features_invariant_to_translation_and_scale():
    rng = np.random.default_rng(0)
    P = rng.random((10, 17, 3)).astype(np.float32)
    P[:, L_SH, :2], P[:, R_SH, :2] = [0.4, 0.3], [0.6, 0.3]
    Q = P.copy()
    Q[..., :2] = Q[..., :2] * 0.5 + 0.2  # misma persona, más lejos y desplazada
    valid = np.ones(10, bool)
    assert np.allclose(pose_features(P, valid)[..., :2], pose_features(Q, valid)[..., :2], atol=1e-5)
    valid[3] = False
    assert (pose_features(P, valid)[3] == 0).all()
