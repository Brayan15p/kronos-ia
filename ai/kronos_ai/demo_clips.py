# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Videos de prueba para la web: un ensamble real de IKEA ASM por mueble, con su anotación.

Elige un video del split de PRUEBA (ningún modelo lo vio al entrenar) de la cámara dev3, de
40–120 s y con la mayor variedad de acciones; baja solo ese archivo del tar del espejo de HF
(lecturas por rango), lo pasa a MP4 H.264 960 px sin audio (≈1 MB) y escribe el JSON con los
tramos en segundos y en español, con el mismo formato que `public/demo/*.json`.

IKEA ASM es CC BY-NC 4.0: estos clips son solo para demostración e investigación.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from . import paths
from .datasets import download, ikea_asm
from .inference.labels_es import LABELS_ES

NOMBRES = {"Lack_Side_Table": "Mesa auxiliar LACK", "Lack_Coffee_Table": "Mesa de centro LACK",
           "Lack_TV_Bench": "Mueble de TV LACK", "Kallax_Shelf_Drawer": "Cajonera KALLAX"}
SOURCE = "IKEA ASM (Ben-Shabat et al., WACV 2021) · CC BY-NC 4.0 · solo investigación"


def probe(video: Path) -> tuple[float, float]:
    """(fps, duración en s) del video, con ffprobe."""
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=r_frame_rate:format=duration", "-of", "json", str(video)],
                         check=True, capture_output=True, text=True).stdout
    d = json.loads(out)
    num, den = d["streams"][0]["r_frame_rate"].split("/")
    return float(num) / float(den), float(d["format"]["duration"])


def to_seconds(annotation: list[dict], fps: float, duration: float) -> list[dict]:
    """Tramos en frames (inclusivos) → segundos, unidos si se repite la etiqueta, en español."""
    segs: list[dict] = []
    for a in sorted(annotation, key=lambda a: a["segment"][0]):
        s, e = int(a["segment"][0]), int(a["segment"][1])
        start, end = round(s / fps, 2), round(min(duration, (e + 1) / fps), 2)
        if end <= start:
            continue
        label = a["label"]
        if segs and segs[-1]["label"] == label and abs(segs[-1]["end"] - start) < 0.05:
            segs[-1]["end"] = end
            continue
        segs.append({"start": start, "end": end, "label": label, "es": LABELS_ES.get(label, label)})
    return segs


def pick(database: dict, furniture: str, available: set[str]) -> str:
    """Video de prueba más útil: de 40–120 s (por nº de frames a 25 fps) y con más acciones distintas."""
    best, score = None, (-1, 0.0)
    for vid, info in database.items():
        if not vid.startswith(furniture + "/") or info.get("subset") != "testing" or vid not in available:
            continue
        ann = info["annotation"]
        frames = max(int(a["segment"][1]) for a in ann) + 1
        seconds = frames / 25
        kinds = len({a["label"] for a in ann} - {"NA"})
        s = (kinds if 40 <= seconds <= 120 else kinds - 100, -abs(seconds - 75))
        if s > score:
            best, score = vid, s
    if not best:
        raise SystemExit(f"No hay videos de prueba de {furniture} en el espejo")
    return best


def make_demo(furniture: str, out_dir: Path, camera: str = "dev3") -> Path:
    paths.ensure()
    download.fetch_small_hf("action_annotations")
    ann = ikea_asm.load(paths.RAW / "action_annotations")
    url = download.HF.format(f=f"ikea_asm_RGB_{furniture}_{camera}.tar")
    members = {"/".join(m["member"].split("/")[:2]) for m in download.list_tar_members(url) if m["member"].endswith(".avi")}
    vid = pick(ann.database, furniture, members)
    print(f"{furniture}: {vid}", flush=True)
    raw = download.fetch_videos_hf([vid], furniture, camera, max_gb=2.0)[0]["path"]

    scan = vid.split("/", 1)[1].split("_")[0]
    stem = f"ikea_asm_{furniture.lower()}_{scan}"
    out_dir.mkdir(parents=True, exist_ok=True)
    mp4 = out_dir / f"{stem}.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-an", "-vf", "scale=960:-2,fps=25",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "32", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", str(mp4)], check=True)
    fps_src, _ = probe(Path(raw))
    _, duration = probe(mp4)
    segs = to_seconds(ann.database[vid]["annotation"], fps_src, duration)
    meta = {"video": f"/demo/{mp4.name}", "video_id": vid, "camera": camera, "split": "testing",
            "furniture": furniture, "fps": 25, "duration_s": round(duration, 2), "source": SOURCE, "segments": segs}
    (out_dir / f"{stem}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    # Índice que lee la web para saber qué video de prueba tiene cada mueble.
    index_path = out_dir / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    index[furniture] = {"video": f"/demo/{mp4.name}", "truth": f"/demo/{stem}.json",
                        "nombre": f"{NOMBRES.get(furniture, furniture)} · IKEA ASM {scan}"}
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n")
    shutil.rmtree(Path(raw).parent.parent, ignore_errors=True)  # el AVI original no se guarda
    print(f"OK {mp4} {mp4.stat().st_size / 1e6:.1f} MB · {len(segs)} tramos · {duration:.0f} s", flush=True)
    return mp4
