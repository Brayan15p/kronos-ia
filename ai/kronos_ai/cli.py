# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""CLI: python -m kronos_ai.cli <comando>. Ver ai/README.md."""
from __future__ import annotations

import argparse
from pathlib import Path
import json
import platform
import shutil
import subprocess
import sys

import yaml

from . import paths


def cmd_diagnose(_):
    import torch
    paths.ensure()  # KRONOS_DATA puede no existir todavía (p. ej. /kaggle/tmp en sesiones nuevas)
    info = {"python": sys.version.split()[0], "platform": platform.platform(),
            "cpu_count": __import__("os").cpu_count(), "torch": torch.__version__,
            "cuda": torch.cuda.is_available(),
            "mps": getattr(torch.backends, "mps", None) is not None and torch.backends.mps.is_available(),
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "disk_free_gb": round(shutil.disk_usage(paths.DATA_ROOT.parent).free / 1e9, 1),
            "data_root": str(paths.DATA_ROOT)}
    if info["cuda"]:
        info["gpu"] = torch.cuda.get_device_name(0)
        info["vram_gb"] = round(torch.cuda.get_device_properties(0).total_memory / 1e9, 1)
    print(json.dumps(info, indent=2))


def furniture_list(cfg: dict) -> list[str]:
    """`furniture` puede ser un mueble o una lista (entrenar varios muebles a la vez)."""
    f = cfg["furniture"]
    return [f] if isinstance(f, str) else list(f)


def cmd_download(a):
    from .datasets import download, ikea_asm
    paths.ensure()
    cfg = yaml.safe_load(open(a.config))["dataset"]
    try:  # fuente oficial (Drive); si da "cuota excedida", el espejo de HF (mismo SHA-256)
        if a.hf_only:
            raise RuntimeError("--hf-only")
        download.fetch_small("action_annotations")
    except Exception as e:  # noqa: BLE001 - cualquier fallo de Drive cae al espejo verificado
        print(f"Anotaciones desde el espejo de HF ({e})", flush=True)
        download.fetch_small_hf("action_annotations")
    ann = ikea_asm.load(paths.RAW / "action_annotations")
    df = ikea_asm.segments_frame(ann)
    plan = []
    for furn in furniture_list(cfg):
        url = download.HF.format(f=f"ikea_asm_RGB_{furn}_{cfg['camera']}.tar")
        remote = download.list_tar_members(url)
        avail = {"/".join(m["member"].split("/")[:2]): m["size"] for m in remote if m["member"].endswith(".avi")}
        sel = ikea_asm.select_pilot(df, furn, avail, cfg["n_train"], cfg["n_test"])
        gb = sum(avail[v] for v in sel) / 1e9
        print(f"{furn}: {len(sel)} videos, {gb:.2f} GB", flush=True)
        plan.append((furn, sel, gb))
    total = sum(gb for *_, gb in plan)
    if total > cfg["max_download_gb"]:
        raise SystemExit(f"La selección pesa {total:.1f} GB > presupuesto {cfg['max_download_gb']} GB")
    allsel = [v for _, sel, _ in plan for v in sel]
    (paths.RAW / "pilot_selection.json").write_text(json.dumps(allsel, indent=2))
    try:
        download.fetch_small_hf("utility_files")
    except Exception as e:  # noqa: BLE001 - no bloquea el entrenamiento
        print("utility_files no disponible:", e)
    for furn, sel, gb in plan:
        download.fetch_videos_hf(sel, furn, cfg["camera"], gb + 0.01)


def cmd_prepare(a):
    from .datasets import ikea_asm, stats
    from .video import decode
    cfg = yaml.safe_load(open(a.config))["dataset"]
    ann = ikea_asm.load(paths.RAW / "action_annotations")
    df = ikea_asm.segments_frame(ann)
    sel = json.loads((paths.RAW / "pilot_selection.json").read_text())
    meta = {}
    for v in sel:
        p = paths.VIDEOS / v / cfg["camera"] / "scan_video.avi"
        if not p.exists():
            continue
        pr = decode.probe(p)
        n = decode.count_frames(p)
        meta[v] = {"path": str(p), "fps": pr["fps"], "camera": cfg["camera"], "n_decoded_frames": n,
                   "nframes_db": ann.nframes.get((v, cfg["camera"])),
                   "last_annotated_frame": int(df[df.video_id == v].end_frame.max())}
    train = [v for v in meta if ann.database[v]["subset"] == "training"]
    val = ikea_asm.val_from_train(train, cfg["n_val"])
    man = ikea_asm.build_manifest(df, meta, set(val))
    leaks = ikea_asm.check_leakage(man)
    if leaks:
        raise SystemExit("FUGA DE DATOS: " + "; ".join(leaks))
    out = paths.DATA_ROOT / "manifest.parquet"
    man.to_parquet(out, index=False)
    man.to_csv(out.with_suffix(".csv"), index=False)
    (paths.DATA_ROOT / "video_meta.json").write_text(json.dumps(meta, indent=2))
    rep = {"validation_report": ikea_asm.validate(df[df.video_id.isin(meta)]),
           "classes": ann.classes, "taxonomy": ikea_asm.TAXONOMY_VERSION,
           **stats.describe(man, meta)}
    (paths.DATA_ROOT / "dataset_stats.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    print(json.dumps({k: rep[k] for k in ("validation_report", "videos_per_split", "frame_check")},
                     indent=2))


def cmd_extract(a):
    from .features import extract
    cfg = yaml.safe_load(open(a.config))["features"]
    if a.encoder == "hands":  # produce "hands_dino" y "pose" en una sola pasada
        from .features import hands
        hands.run(cfg, limit=a.limit)
    else:
        extract.run(a.encoder, cfg, limit=a.limit)


def cmd_train(a):
    from .training import train
    cfg = yaml.safe_load(open(a.config))
    if a.seed is not None:
        cfg["train"]["seed"] = a.seed
    train.run(a.encoder, a.model, cfg, smoke=a.smoke, multitask=a.multitask)


def cmd_infer(a):
    from .inference import pipeline
    res = pipeline.analyze(a.video, a.model_dir)
    print(json.dumps(res, indent=2, ensure_ascii=False)[:4000])


def cmd_export_web(a):
    from .export_web import export
    for d in ([Path(a.model_dir)] if a.model_dir else sorted(p.parent for p in paths.MODELS.glob("hands_dino*/config.json"))):
        export(d)


def cmd_pull(_):
    from . import hub
    hub.pull()


def cmd_push(a):
    from . import hub
    hub.push(a.message)


def cmd_serve(a):
    import uvicorn
    uvicorn.run("kronos_ai.api.app:app", host=a.host, port=a.port)


def cmd_make_demo(a):
    from .demo_clips import make_demo
    for furn in a.furniture:
        make_demo(furn, Path(a.out))


def main():
    ap = argparse.ArgumentParser(prog="kronos_ai")
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("diagnose").set_defaults(f=cmd_diagnose)
    sp.add_parser("pull", help="trae KRONOS_DATA desde el dataset privado de HF").set_defaults(f=cmd_pull)
    p = sp.add_parser("push", help="sube KRONOS_DATA (sin videos) al dataset privado de HF")
    p.add_argument("-m", "--message", default="kronos: sincronización"); p.set_defaults(f=cmd_push)
    for name, f in (("download", cmd_download), ("prepare", cmd_prepare)):
        p = sp.add_parser(name); p.add_argument("--config", default="configs/pilot_lack_side_table.yaml"); p.set_defaults(f=f)
        if name == "download":
            p.add_argument("--hf-only", action="store_true", help="anotaciones desde el espejo de HF (sin Drive)")
    p = sp.add_parser("extract"); p.add_argument("--encoder", default="r3d_18"); p.add_argument("--limit", type=int)
    p.add_argument("--config", default="configs/pilot_lack_side_table.yaml"); p.set_defaults(f=cmd_extract)
    p = sp.add_parser("train"); p.add_argument("--encoder", default="r3d_18"); p.add_argument("--model", default="mstcn")
    p.add_argument("--smoke", action="store_true"); p.add_argument("--multitask", action="store_true")
    p.add_argument("--seed", type=int)
    p.add_argument("--config", default="configs/pilot_lack_side_table.yaml"); p.set_defaults(f=cmd_train)
    p = sp.add_parser("infer"); p.add_argument("video"); p.add_argument("--model-dir", default=str(paths.MODELS / "current")); p.set_defaults(f=cmd_infer)
    p = sp.add_parser("export-web", help="modelo hands_dino → JSON para probarlo en Kronos (navegador)")
    p.add_argument("--model-dir"); p.set_defaults(f=cmd_export_web)
    p = sp.add_parser("make-demo", help="video de prueba + anotación por mueble para la web (public/demo)")
    p.add_argument("furniture", nargs="+"); p.add_argument("--out", default="../public/demo"); p.set_defaults(f=cmd_make_demo)
    p = sp.add_parser("serve"); p.add_argument("--host", default="127.0.0.1"); p.add_argument("--port", type=int, default=8765); p.set_defaults(f=cmd_serve)
    a = ap.parse_args(); a.f(a)


if __name__ == "__main__":
    main()
