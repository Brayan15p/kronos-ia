# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""V-JEPA 2 sobre el clip de manos: forma de la salida y que el movimiento cambie el vector (modelo diminuto
aleatorio, sin descargar pesos)."""
import numpy as np
import pytest

torch = pytest.importorskip("torch")
transformers = pytest.importorskip("transformers")


def _tiny_encoder():
    if not hasattr(transformers, "VJEPA2Model"):
        pytest.skip("transformers sin V-JEPA 2 (requiere >= 4.53)")
    from kronos_ai.features.extract import Encoder
    cfg = transformers.VJEPA2Config(hidden_size=32, num_attention_heads=2, num_hidden_layers=2, crop_size=224,
                                    frames_per_clip=16, pred_hidden_size=32, pred_num_attention_heads=2,
                                    pred_num_hidden_layers=1)
    torch.manual_seed(0)
    enc = object.__new__(Encoder)
    enc.name, enc.device, enc.revision = "vjepa2", "cpu", "tiny"
    enc.model = transformers.VJEPA2Model(cfg).eval()
    enc.mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 1, 3, 1, 1)
    enc.std = torch.tensor([0.229, 0.224, 0.225]).view(1, 1, 3, 1, 1)
    return enc


def test_clip_motion_forma_y_movimiento():
    enc = _tiny_encoder()
    rng = np.random.default_rng(0)
    quieto = np.repeat(rng.integers(0, 255, (1, 1, 224, 224, 3), dtype=np.uint8), 16, axis=1)
    movido = quieto.copy()
    movido[0, 8:, 50:150, 50:150] = 255                       # algo aparece en la 2.ª mitad del clip
    out = enc.clip_motion(np.concatenate([quieto, movido]))
    assert out.shape == (2, 64)                               # [media, 2.ª − 1.ª mitad] × hidden 32
    assert np.abs(out[0, 32:]).max() < np.abs(out[1, 32:]).max()   # sin movimiento la diferencia es menor


def test_dimension_registrada():
    from kronos_ai.features.extract import ENCODERS, dim
    assert dim("hands_vjepa2") == 2 * ENCODERS["vjepa2"]["dim"]
    assert dim("hands_vjepa2+hands_dino+pose") == 2048 + 768 + 81


def test_una_pasada_produce_los_tres(tmp_path, monkeypatch):
    """hands.extract_video con V-JEPA 2: misma detección, tres cachés (hands_dino, pose, hands_vjepa2)."""
    cv2 = pytest.importorskip("cv2")
    from kronos_ai.features import hands
    vid = tmp_path / "v.mp4"
    w = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 16, (320, 240))
    for i in range(16 * 3):
        f = np.zeros((240, 320, 3), np.uint8); f[:, (i * 5) % 320] = 255; w.write(f)
    w.release()
    pts = np.tile(np.array([[0.5, 0.5, 0.9]], np.float32), (17, 1))
    monkeypatch.setattr(hands, "_detector", lambda: None)
    monkeypatch.setattr(hands, "_detect", lambda _m, _img: pts)

    class FakeDino:
        revision = "fake"
        def frames(self, imgs):
            return np.ones((len(imgs), 384), np.float32)

    names = ["hands_dino", "pose", "hands_vjepa2"]
    dirs = {**{n: tmp_path / n for n in names}, **{n + "_index": {} for n in names}}
    cfg = {"window_s": 2.0, "stride_s": 0.5, "num_frames": 16}
    hands.extract_video(vid, "sha", cfg, dirs, FakeDino(), _tiny_encoder())
    for n in names:
        z = np.load(dirs[n + "_index"]["sha"])
        assert len(z["feats"]) == len(z["centers_s"]) > 0
    assert np.load(dirs["hands_vjepa2_index"]["sha"])["feats"].shape[1] == 64
