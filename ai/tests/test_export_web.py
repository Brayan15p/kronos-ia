# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""El modelo exportado para la web da las mismas probabilidades que en PyTorch."""
import base64
import json

import numpy as np
import pytest

torch = pytest.importorskip("torch")
ort = pytest.importorskip("onnxruntime")
pytest.importorskip("onnx")


def _model_dir(tmp_path, encoder="hands_dino", multitask=True):
    from kronos_ai.models.heads import build
    classes = ["NA", "pick up leg", "spin leg", "tighten leg"]
    n_out = len(classes) + (5 if multitask else 0)
    torch.manual_seed(0)
    head = build("mstcn", 768, n_out)
    d = tmp_path / f"{encoder}_mstcn_mt"; d.mkdir()
    torch.save(head.state_dict(), d / "head.pt")
    (d / "config.json").write_text(json.dumps({
        "model_version": "kronos-har-test", "encoder": encoder, "head": "mstcn", "n_outputs": n_out,
        "multitask": multitask, "classes": classes, "taxonomy_version": "t", "furniture": "Lack_Side_Table",
        "features": {"window_s": 2.0, "stride_s": 0.5, "num_frames": 16, "size": 224},
        "abstention_threshold": 0.6, "test_metrics": {"f1@50": 58.2, "edit": 72.5}, "provenance": "prueba"}))
    return d, head, classes


def test_exporta_y_coincide_con_pytorch(tmp_path):
    from kronos_ai.export_web import SCHEMA, export
    d, head, classes = _model_dir(tmp_path)
    out = json.loads(export(d).read_text())
    assert out["schema"] == SCHEMA and out["furniture"] == ["Lack_Side_Table"]
    assert [c["es"] for c in out["classes"]][1] == "Tomar pata"
    assert out["features"]["fps"] == 8 and out["features"]["pool"] == "mean+delta"
    sess = ort.InferenceSession(base64.b64decode(out["onnx_base64"]))
    x = np.random.default_rng(1).normal(size=(1, 768, 123)).astype(np.float32)  # T distinto al de exportación
    got = sess.run(None, {"features": x})[0]
    with torch.no_grad():
        ref = torch.softmax(head.eval()(torch.from_numpy(x))[-1][:, : len(classes)], 1).numpy()
    assert got.shape == (1, len(classes), 123)
    np.testing.assert_allclose(got, ref, atol=1e-5)


def test_rechaza_encoders_que_no_corren_en_el_navegador(tmp_path):
    from kronos_ai.export_web import export
    d, *_ = _model_dir(tmp_path, encoder="videomae", multitask=False)
    with pytest.raises(SystemExit, match="navegador"):
        export(d)


def test_ventanas_para_el_navegador():
    """Fija los índices de ventana que src/lib/visionInference.ts debe reproducir."""
    from kronos_ai.features.extract import windows
    times = np.arange(0, 5.01, 1 / 8)
    centers, idx = windows(times, 2.0, 0.5, 16)
    assert centers.tolist()[:3] == [0.0, 0.5, 1.0] and len(centers) == 11
    assert idx[0].tolist() == [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]
    assert idx[4].tolist() == list(range(9, 25))
