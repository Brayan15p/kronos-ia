# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""La sincronización con HF nunca debe subir videos y sí lo necesario para retomar."""
from fnmatch import fnmatch

import pytest

from kronos_ai import hub


def _subido(path: str) -> bool:
    return any(fnmatch(path, p) for p in hub.PATTERNS) and not any(fnmatch(path, p) for p in hub.IGNORE)


@pytest.mark.parametrize("path", ["videos/Lack_Side_Table/0001/dev3/scan_video.avi",
                                  "videos/Lack_Side_Table/0001/dev3/scan_video.part"])
def test_nunca_sube_videos(path):
    assert not _subido(path)


@pytest.mark.parametrize("path", ["features/videomae/abc.npz", "runs/r3d_18_mstcn/results.json",
                                  "models/current/model.pt", "manifest.parquet",
                                  "videos/download_log.json", "raw/action_annotations.zip"])
def test_sube_lo_necesario_para_retomar(path):
    assert _subido(path)


def test_prefijo_por_corrida():
    assert hub.prefixed(["runs/**"], "piloto") == ["piloto/runs/**"]


def test_sin_repo_falla_claro(monkeypatch):
    monkeypatch.delenv("KRONOS_HF_REPO", raising=False)
    monkeypatch.delenv("HF_TOKEN", raising=False)
    with pytest.raises(SystemExit):
        hub.repo_id()


def test_repo_sale_del_usuario_del_token(monkeypatch):
    import huggingface_hub
    monkeypatch.setenv("KRONOS_HF_REPO", "x")  # así monkeypatch deshace lo que repo_id escribe
    monkeypatch.delenv("KRONOS_HF_REPO")
    monkeypatch.setenv("HF_TOKEN", "hf_prueba")
    monkeypatch.setattr(huggingface_hub, "whoami", lambda: {"name": "ana"})
    assert hub.repo_id() == "ana/kronos-data"
