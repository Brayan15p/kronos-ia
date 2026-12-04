# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
from fastapi.testclient import TestClient


def _client(tmp_path, monkeypatch):
    monkeypatch.setenv("KRONOS_MODELS", str(tmp_path / "models"))
    from kronos_ai.api.app import app
    return TestClient(app)


def test_health_and_no_models(tmp_path, monkeypatch, synthetic_video):
    c = _client(tmp_path, monkeypatch)
    assert c.get("/health").json()["models_available"] == 0
    assert c.get("/v1/models").json() == {"models": []}
    r = c.post("/v1/analyses", files={"file": ("v.mp4", synthetic_video.read_bytes(), "video/mp4")})
    assert r.status_code == 503 and r.json()["detail"]["code"] == "model_unavailable"  # nunca simula


def test_unknown_analysis(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    assert c.get("/v1/analyses/nope").status_code == 404


def test_rejects_bad_type_when_model_exists(tmp_path, monkeypatch):
    import json
    d = tmp_path / "models" / "m1"; d.mkdir(parents=True)
    (d / "config.json").write_text(json.dumps({"model_version": "x", "encoder": "r3d_18", "head": "linear",
                                               "taxonomy_version": "t", "provenance": "SINTÉTICO"}))
    c = _client(tmp_path, monkeypatch)
    r = c.post("/v1/analyses", files={"file": ("v.txt", b"hola", "text/plain")})
    assert r.status_code == 415
    r = c.post("/v1/analyses", files={"file": ("v.mp4", b"no es video", "video/mp4")})
    assert r.status_code == 422
