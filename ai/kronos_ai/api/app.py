# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""API local de análisis (FastAPI). Escucha en 127.0.0.1 por defecto; el video no sale del equipo.

Trabajos en memoria con estados queued → processing → completed | failed | cancelled.
Si no hay modelo entrenado, POST /v1/analyses responde 503 'model_unavailable' (nunca simula).
"""
from __future__ import annotations

import os
import shutil
import tempfile
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .. import paths
from ..inference import pipeline

MAX_BYTES = int(os.environ.get("KRONOS_MAX_UPLOAD_MB", "1024")) * 1024 * 1024
MAX_DURATION_S = float(os.environ.get("KRONOS_MAX_DURATION_S", "1800"))
ALLOWED = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
TMP = Path(tempfile.mkdtemp(prefix="kronos_ai_"))  # solo se borra lo que crea el servicio

app = FastAPI(title="Kronos Intelligence Engine (experimental)", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get(
    "KRONOS_CORS", "http://localhost:8080,http://127.0.0.1:8080").split(","),
    allow_methods=["*"], allow_headers=["*"])
_jobs: dict[str, dict] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=1)


class Job(BaseModel):
    analysis_id: str
    status: str
    progress: float = 0.0
    model_id: str
    error: str | None = None
    result: dict | None = None


def _models_root() -> Path:
    return Path(os.environ.get("KRONOS_MODELS", paths.MODELS))


@app.get("/health")
def health():
    return {"status": "ok", "models_available": len(pipeline.list_models(_models_root())),
            "engine": "kronos-ai", "version": app.version}


@app.get("/v1/models")
def models():
    return {"models": pipeline.list_models(_models_root())}


def _run(aid: str, path: Path, model_dir: Path):
    def prog(p):
        with _lock:
            _jobs[aid]["progress"] = p
    with _lock:
        if _jobs[aid]["status"] == "cancelled":
            return
        _jobs[aid]["status"] = "processing"
    try:
        res = pipeline.analyze(path, model_dir, prog)
        with _lock:
            if _jobs[aid]["status"] != "cancelled":
                _jobs[aid].update(status="completed", result={"analysis_id": aid, **res}, progress=1.0)
    except Exception as e:  # noqa: BLE001
        with _lock:
            _jobs[aid].update(status="failed", error=f"{type(e).__name__}: {e}")
    finally:
        path.unlink(missing_ok=True)  # retención: el video temporal se borra al terminar


@app.post("/v1/analyses", status_code=202)
async def create(file: UploadFile = File(...), model_id: str = Form(None)):
    avail = pipeline.list_models(_models_root())
    if not avail:
        raise HTTPException(503, {"code": "model_unavailable",
                                  "message": "No hay un modelo entrenado disponible en este equipo."})
    mid = model_id or avail[0]["id"]
    if mid not in {m["id"] for m in avail}:
        raise HTTPException(404, {"code": "unknown_model", "message": mid})
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(415, {"code": "unsupported_type", "message": f"Extensión {ext!r} no permitida"})
    aid = uuid.uuid4().hex
    dst = TMP / f"{aid}{ext}"
    size = 0
    with open(dst, "wb") as out:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > MAX_BYTES:
                out.close(); dst.unlink(missing_ok=True)
                raise HTTPException(413, {"code": "too_large", "message": "Archivo demasiado grande"})
            out.write(chunk)
    try:
        info = pipeline.decode.probe(dst)
    except Exception:  # noqa: BLE001
        dst.unlink(missing_ok=True)
        raise HTTPException(422, {"code": "invalid_video", "message": "No se pudo decodificar el video"})
    if info["duration_s"] and info["duration_s"] > MAX_DURATION_S:
        dst.unlink(missing_ok=True)
        raise HTTPException(422, {"code": "too_long", "message": "Video demasiado largo"})
    with _lock:
        _jobs[aid] = {"analysis_id": aid, "status": "queued", "progress": 0.0, "model_id": mid,
                      "error": None, "result": None}
    _pool.submit(_run, aid, dst, _models_root() / mid)
    return Job(**_jobs[aid])


def _get(aid: str) -> dict:
    with _lock:
        if aid not in _jobs:
            raise HTTPException(404, {"code": "not_found", "message": aid})
        return dict(_jobs[aid])


@app.get("/v1/analyses/{aid}")
def get(aid: str):
    return Job(**_get(aid))


@app.get("/v1/analyses/{aid}/segments")
def segments(aid: str):
    j = _get(aid)
    if j["status"] != "completed":
        raise HTTPException(409, {"code": "not_ready", "message": j["status"]})
    return {"analysis_id": aid, "segments": j["result"]["segments"]}


@app.delete("/v1/analyses/{aid}", status_code=204)
def delete(aid: str):
    _get(aid)
    with _lock:
        j = _jobs.pop(aid)
        if j["status"] in ("queued", "processing"):
            j["status"] = "cancelled"; _jobs[aid] = j  # el hilo lo verá y no publicará resultado
    return None


@app.on_event("shutdown")
def _cleanup():
    shutil.rmtree(TMP, ignore_errors=True)
