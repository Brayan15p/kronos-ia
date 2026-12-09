# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Persistencia en la nube: sincroniza KRONOS_DATA con un dataset PRIVADO de Hugging Face.

Así cualquier sesión (Kaggle, Colab u otra) retoma donde quedó la anterior:
- `pull` al empezar: trae anotaciones, manifiesto, características, checkpoints y modelos.
- `push` después de cada paso: sube lo nuevo (HF solo transfiere los archivos que cambiaron).

Los videos NUNCA se suben: se vuelven a leer del espejo público NeqCene/ikea_asm cuando hacen falta.
Configuración: HF_TOKEN (token con permiso de escritura) y KRONOS_HF_REPO ("usuario/kronos-data").
Cada corrida vive en una carpeta del repo con el nombre de la carpeta de KRONOS_DATA
(p. ej. KRONOS_DATA=/kaggle/tmp/piloto → carpeta "piloto/"), para no mezclar experimentos.
"""
from __future__ import annotations

import os

from . import paths

# Lo que vale la pena conservar entre sesiones (pequeño) — nunca *.avi ni descargas a medias.
PATTERNS = [
    "raw/action_annotations.zip", "raw/utility_files.zip", "raw/*.json",
    "videos/download_log.json",  # SHA-256 de cada video: es la llave de la caché de características
    "manifest.*", "video_meta.json", "dataset_stats.json",
    "features/**", "runs/**", "models/**",
]
IGNORE = ["**/*.avi", "**/*.part", "**/*.mp4"]
DEFAULT_REPO_NAME = "kronos-data"


def repo_id() -> str:
    """KRONOS_HF_REPO si está; si no, `<usuario del token>/kronos-data` (no hay que escribir el usuario a mano)."""
    rid = os.environ.get("KRONOS_HF_REPO")
    if rid:
        return rid
    if os.environ.get("HF_TOKEN"):
        from huggingface_hub import whoami
        rid = f"{whoami()['name']}/{DEFAULT_REPO_NAME}"
        os.environ["KRONOS_HF_REPO"] = rid
        return rid
    raise SystemExit("Falta HF_TOKEN (o KRONOS_HF_REPO, p. ej. 'tu-usuario/kronos-data').")


def prefixed(patterns: list[str], prefix: str) -> list[str]:
    return [f"{prefix}/{p}" for p in patterns]


def pull() -> None:
    from huggingface_hub import create_repo, snapshot_download
    rid, run = repo_id(), paths.DATA_ROOT.name
    create_repo(rid, repo_type="dataset", private=True, exist_ok=True)
    paths.ensure()
    snapshot_download(rid, repo_type="dataset", local_dir=paths.DATA_ROOT.parent,
                      allow_patterns=prefixed(PATTERNS, run), ignore_patterns=IGNORE)
    print(f"pull OK: {rid}/{run} → {paths.DATA_ROOT}", flush=True)


def push(message: str = "kronos: sincronización") -> None:
    from huggingface_hub import create_repo, upload_folder
    rid, run = repo_id(), paths.DATA_ROOT.name
    create_repo(rid, repo_type="dataset", private=True, exist_ok=True)
    upload_folder(repo_id=rid, repo_type="dataset", folder_path=paths.DATA_ROOT, path_in_repo=run,
                  allow_patterns=PATTERNS, ignore_patterns=IGNORE, commit_message=message)
    print(f"push OK: {paths.DATA_ROOT} → {rid}/{run}", flush=True)
