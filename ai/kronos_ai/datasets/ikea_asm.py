# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Parser real de las anotaciones de IKEA ASM (action_annotations.zip, versión 1.3).

Formatos verificados en el archivo oficial:
- gt_segments.json: {"version", "database": {"<Mueble>/<escaneo>": {"subset": "training"|"testing",
  "annotation": [{"label": str, "segment": [ini, fin]}]}}}. Los segmentos son índices de FRAME
  inclusivos en ambos extremos y contiguos (fin_i + 1 == ini_{i+1}); cubren todo el video.
- La clase de fondo oficial es "NA" (sin acción anotada); "other" es una acción real distinta.
  No se mezclan: NA = fondo, other = acción no listada.
- ikea_annotation_db_full (SQLite): tabla videos con nframes por cámara (dev1, dev2, dev3).
"""
from __future__ import annotations

import json
import sqlite3
import zipfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

BACKGROUND = "NA"
TAXONOMY_VERSION = "ikea_asm_v1.3_33"


@dataclass
class Annotations:
    database: dict
    version: str
    nframes: dict  # (video_id, camera) -> nframes

    @property
    def classes(self) -> list[str]:
        """Las 33 etiquetas oficiales, con NA (fondo) en el índice 0 y el resto en orden alfabético."""
        labels = {a["label"] for v in self.database.values() for a in v["annotation"]}
        return [BACKGROUND] + sorted(labels - {BACKGROUND})


def load(ann_dir: Path) -> Annotations:
    ann_dir = Path(ann_dir)
    if not (ann_dir / "gt_segments.json").exists() and (ann_dir.parent / "action_annotations.zip").exists():
        zipfile.ZipFile(ann_dir.parent / "action_annotations.zip").extractall(ann_dir)
    d = json.loads((ann_dir / "gt_segments.json").read_text())
    nframes = {}
    db = ann_dir / "ikea_annotation_db_full"
    if db.exists():
        con = sqlite3.connect(db)
        for path, cam, n in con.execute("select video_path, camera, nframes from videos"):
            # video_path: "<Mueble>/<escaneo>/<cam>/images" (se normaliza a "<Mueble>/<escaneo>")
            vid = "/".join(Path(path).parts[:2])
            nframes[(vid, cam)] = n
    return Annotations(d["database"], d["version"], nframes)


def segments_frame(ann: Annotations) -> pd.DataFrame:
    rows = []
    for vid, info in ann.database.items():
        furniture, scan = vid.split("/", 1)
        for a in info["annotation"]:
            s, e = int(a["segment"][0]), int(a["segment"][1])
            rows.append({"video_id": vid, "assembly_id": vid, "subject_id": scan.split("_")[0],
                         "furniture_type": furniture, "original_action_label": a["label"],
                         "start_frame": s, "end_frame": e, "split": info.get("subset")})
    df = pd.DataFrame(rows)
    cls = {c: i for i, c in enumerate(ann.classes)}
    df["action_id"] = df.original_action_label.map(cls)
    return df


def validate(df: pd.DataFrame) -> dict:
    """Comprueba intervalos inválidos, solapes y huecos. Devuelve un reporte (no corrige)."""
    rep = {"invalid": 0, "overlaps": 0, "gaps": 0, "videos": int(df.video_id.nunique())}
    for _, g in df.sort_values(["video_id", "start_frame"]).groupby("video_id"):
        s, e = g.start_frame.to_numpy(), g.end_frame.to_numpy()
        rep["invalid"] += int((e < s).sum())
        rep["overlaps"] += int((s[1:] <= e[:-1]).sum())
        rep["gaps"] += int((s[1:] > e[:-1] + 1).sum())
    return rep


def select_pilot(df: pd.DataFrame, furniture: str, available: dict[str, int], n_train: int,
                 n_test: int) -> list[str]:
    """Elige los videos más livianos (available: video_id -> bytes) de cada split oficial."""
    sub = df[df.furniture_type == furniture].groupby("video_id").split.first()
    sel = []
    for split, n in (("training", n_train), ("testing", n_test)):
        ids = [v for v in sub[sub == split].index if v in available]
        sel += sorted(ids, key=lambda v: available[v])[:n]
    return sel


def val_from_train(train_ids: list[str], n_val: int, seed: int = 42) -> list[str]:
    """Validación derivada SOLO de training, agrupando por sujeto para evitar fuga."""
    subjects = sorted({v.split("/")[1].split("_")[0] for v in train_ids})
    rng = np.random.default_rng(seed)
    rng.shuffle(subjects)
    val, chosen = [], set()
    for s in subjects:
        if len(val) >= n_val:
            break
        chosen.add(s)
        val += [v for v in train_ids if v.split("/")[1].split("_")[0] == s]
    return sorted(val)


def build_manifest(df: pd.DataFrame, video_meta: dict[str, dict], val_ids: set[str]) -> pd.DataFrame:
    """video_meta: video_id -> {path, fps, camera, n_decoded_frames}. Tiempos en ms según FPS real."""
    m = df[df.video_id.isin(video_meta)].copy()
    m["camera_id"] = m.video_id.map(lambda v: video_meta[v]["camera"])
    m["video_path"] = m.video_id.map(lambda v: video_meta[v]["path"])
    m["fps"] = m.video_id.map(lambda v: video_meta[v]["fps"])
    m["start_ms"] = (m.start_frame / m.fps * 1000).round().astype(int)
    m["end_ms"] = ((m.end_frame + 1) / m.fps * 1000).round().astype(int)  # fin inclusivo → +1 frame
    m["duration_ms"] = m.end_ms - m.start_ms
    m.loc[m.video_id.isin(val_ids), "split"] = "validation"
    m["split"] = m.split.replace({"training": "train", "testing": "test"})
    cols = ["video_id", "assembly_id", "subject_id", "furniture_type", "camera_id", "video_path",
            "action_id", "original_action_label", "start_frame", "end_frame", "start_ms", "end_ms",
            "duration_ms", "fps", "split"]
    return m[cols].reset_index(drop=True)


def check_leakage(manifest: pd.DataFrame) -> list[str]:
    """Un ensamblaje (y su sujeto en train/val) no puede aparecer en más de un split."""
    errs = []
    per = manifest.groupby("assembly_id").split.nunique()
    errs += [f"ensamblaje en varios splits: {a}" for a in per[per > 1].index]
    tv = manifest[manifest.split.isin(["train", "validation"])]
    s = tv.groupby("subject_id").split.nunique()
    errs += [f"sujeto en train y validation: {x}" for x in s[s > 1].index]
    return errs


def frame_labels(manifest: pd.DataFrame, video_id: str, n_frames: int) -> np.ndarray:
    lab = np.zeros(n_frames, np.int64)  # 0 = NA (fondo)
    for r in manifest[manifest.video_id == video_id].itertuples():
        lab[r.start_frame:min(r.end_frame, n_frames - 1) + 1] = r.action_id
    return lab


def verb_object_map(ann_dir: Path, classes: list[str]) -> dict:
    """Descompone cada etiqueta oficial en (verbo atómico, objeto) usando la base SQLite oficial
    (tablas atomic_actions × objects). Ej.: "pick up leg" = "pick up ..." + "leg".
    NA → ("NA", "ninguno"). Devuelve índices por clase para entrenar cabezas auxiliares."""
    con = sqlite3.connect(Path(ann_dir) / "ikea_annotation_db_full")
    pairs = set(con.execute(
        "select aa.atomic_action, a.object_name from annotations a "
        "join atomic_actions aa on aa.id = a.atomic_action_id"))
    compose = {}
    for verb, obj in pairs:
        v = " ".join(verb.replace("...", "").split())
        o = (obj or "").strip()
        compose[" ".join(f"{v} {o}".split())] = (v, o or "ninguno")
    verbs, objects, per_class = ["NA"], ["ninguno"], []
    for c in classes:
        if c == BACKGROUND:
            vo = ("NA", "ninguno")
        else:
            vo = compose.get(c)
            if vo is None:  # etiqueta sin par verbo+objeto en la base: se usa la etiqueta como verbo
                vo = (c, "ninguno")
        verbs += [vo[0]] if vo[0] not in verbs else []
        objects += [vo[1]] if vo[1] not in objects else []
        per_class.append((verbs.index(vo[0]), objects.index(vo[1])))
    unmatched = [c for c in classes if c != BACKGROUND and c not in compose]
    return {"verbs": verbs, "objects": objects, "class_to_vo": per_class, "unmatched": unmatched}
