# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Descarga selectiva y reanudable de IKEA ASM desde la fuente oficial (Google Drive de ANU).

- Anotaciones (333 KB) se bajan completas.
- Videos: se leen por rangos HTTP *dentro* del zip de 67 GB (remotezip), así solo se bajan
  los videos elegidos. Cada video se verifica por tamaño y CRC32 del zip y se registra su SHA-256.
- Presupuesto: aborta si la selección supera max_gb.
"""
from __future__ import annotations

import hashlib
import io
import json
import shutil
import time
import urllib.request
import zipfile
import zlib
from pathlib import Path

from .. import paths

DRIVE = "https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t"
FILES = {  # ids oficiales tomados del README de github.com/IkeaASM/IKEA_ASM_Dataset
    "action_annotations": "1SwBNLViktSpk99jhh3sMXVGTMVr6tpju",
    "utility_files": "11D7d8XBRg-CPIxMroviQEaaMhw3EaGnB",
    "rgb_top": "1CFOH-W-6N50AVA_NqHnm06GUsfpcka0L",
    "pretrained_action": "1QksK_Uvty6pTYoGmBGWYYG3scvM_NX2X",
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def fetch_small(name: str, dest_dir: Path = paths.RAW, retries: int = 4) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    out = dest_dir / f"{name}.zip"
    if out.exists() and zipfile.is_zipfile(out):
        return out
    for i in range(retries):
        tmp = out.with_suffix(".part")
        urllib.request.urlretrieve(DRIVE.format(id=FILES[name]), tmp)
        if zipfile.is_zipfile(tmp):
            tmp.rename(out)
            return out
        head = tmp.read_bytes()[:400].decode(errors="ignore")
        tmp.unlink()
        if "Quota exceeded" in head:
            raise RuntimeError(f"{name}: Google Drive reporta 'cuota excedida' para este archivo. "
                               "Reintentar más tarde o descargarlo manualmente desde el navegador.")
        time.sleep(2 ** i)
    raise RuntimeError(f"No se pudo descargar {name}")


class HttpRangeFile(io.RawIOBase):
    """Archivo de solo lectura sobre HTTP Range (sin dependencias). Permite que zipfile lea
    únicamente el directorio central y los miembros elegidos de un zip remoto enorme."""

    def __init__(self, url: str, retries: int = 6):
        self.url, self.retries, self.pos = url, retries, 0
        cr = self._get("bytes=0-0").headers["Content-Range"]
        self.size = int(cr.rsplit("/", 1)[1])

    def _get(self, rng: str):
        for i in range(self.retries):
            try:
                r = urllib.request.urlopen(urllib.request.Request(self.url, headers={"Range": rng}),
                                           timeout=120)
                if r.status == 206:
                    return r
            except Exception as e:  # noqa: BLE001
                print(f"  rango {rng} falló ({e}); reintento")
            time.sleep(2 ** (i + 1))
        raise RuntimeError(f"El servidor no acepta lecturas por rango ahora ({self.url}); reintentar más tarde")

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = {0: off, 1: self.pos + off, 2: self.size + off}[whence]
        return self.pos

    def readinto(self, b):
        n = min(len(b), self.size - self.pos)
        if n <= 0:
            return 0
        # La conexión puede cortarse a mitad de la respuesta (IncompleteRead): se reintenta la
        # lectura completa, no solo la apertura. Si aun así llega algo, se devuelve lo que llegó.
        data = b""
        for i in range(self.retries):
            try:
                data = self._get(f"bytes={self.pos}-{self.pos + n - 1}").read()
                break
            except Exception as e:  # noqa: BLE001 - IncompleteRead, timeout, reset
                data = getattr(e, "partial", b"") or b""
                if data:
                    break
                print(f"  lectura en {self.pos} falló ({e}); reintento", flush=True)
                time.sleep(2 ** (i + 1))
        if not data:
            raise IOError(f"No se pudo leer {self.url} en la posición {self.pos}")
        b[:len(data)] = data
        self.pos += len(data)
        return len(data)


def _open_zip(name: str) -> zipfile.ZipFile:
    raw = HttpRangeFile(DRIVE.format(id=FILES[name]))
    return zipfile.ZipFile(io.BufferedReader(raw, buffer_size=8 << 20))


def list_remote_videos(name: str = "rgb_top") -> list[dict]:
    with _open_zip(name) as z:
        return [{"member": i.filename, "video_id": "/".join(i.filename.split("/")[1:3]),
                 "camera": i.filename.split("/")[3], "size": i.file_size, "crc": i.CRC}
                for i in z.infolist() if i.filename.endswith(".avi")]


def fetch_videos(video_ids: list[str], max_gb: float = 5.0, name: str = "rgb_top",
                 dest: Path = paths.VIDEOS) -> list[dict]:
    want = set(video_ids)
    index = [v for v in list_remote_videos(name) if v["video_id"] in want]
    total = sum(v["size"] for v in index) / 1e9
    if total > max_gb:
        raise RuntimeError(f"La selección pesa {total:.2f} GB > presupuesto {max_gb} GB")
    free = shutil.disk_usage(dest.parent if dest.parent.exists() else Path.home()).free / 1e9
    if free < total * 1.5:
        raise RuntimeError(f"Espacio libre insuficiente: {free:.1f} GB")
    log_path = dest / "download_log.json"
    log = json.loads(log_path.read_text()) if log_path.exists() else {}
    with _open_zip(name) as z:
        for v in index:
            out = dest / v["video_id"] / v["camera"] / "scan_video.avi"
            if out.exists() and log.get(v["video_id"], {}).get("size") == out.stat().st_size == v["size"]:
                continue  # ya descargado y verificado: no duplicar
            out.parent.mkdir(parents=True, exist_ok=True)
            for attempt in range(4):
                try:
                    crc = 0
                    with z.open(v["member"]) as src, open(out, "wb") as dst:
                        for b in iter(lambda: src.read(1 << 20), b""):
                            crc = zlib.crc32(b, crc); dst.write(b)
                    if crc != v["crc"] or out.stat().st_size != v["size"]:
                        raise IOError("CRC/tamaño no coincide")
                    break
                except Exception as e:  # noqa: BLE001 - reintento con backoff
                    print(f"  reintento {attempt + 1} {v['video_id']}: {e}")
                    time.sleep(2 ** attempt)
            else:
                raise RuntimeError(f"Fallo definitivo descargando {v['video_id']}")
            log[v["video_id"]] = {"path": str(out), "size": v["size"], "sha256": sha256(out),
                                  "camera": v["camera"]}
            log_path.write_text(json.dumps(log, indent=2))
            print(f"OK {v['video_id']} {v['size'] / 1e6:.0f} MB")
    return [log[v["video_id"]] | {"video_id": v["video_id"]} for v in index]


# ── Espejo de Hugging Face (NeqCene/ikea_asm) ────────────────────────────────────────────────
# Procedencia verificada (2026-12-04): action_annotations.zip tiene el MISMO SHA-256 que el oficial
# de Drive (8f1645f3…), y el tar Lack_Side_Table_dev3 suma exactamente los bytes de esos videos en
# el zip oficial (16 848 516 250). Se usa solo cuando Drive devuelve "cuota excedida".
HF = "https://huggingface.co/datasets/NeqCene/ikea_asm/resolve/main/{f}"


def hf_sha256sums() -> dict[str, str]:
    txt = urllib.request.urlopen(HF.format(f="SHA256SUMS"), timeout=60).read().decode()
    return {ln.split()[1]: ln.split()[0] for ln in txt.splitlines() if ln.strip()}


def copy_range(f: "HttpRangeFile", start: int, size: int, part: Path, chunk: int = 32 << 20) -> None:
    """Copia [start, start+size) a `part`, reanudando desde lo que ya tenga. Avanza solo por lo
    que de verdad llegó (una lectura puede devolver menos bytes de los pedidos)."""
    done = part.stat().st_size if part.exists() else 0
    with open(part, "ab") as dst:
        while done < size:
            f.seek(start + done)
            data = f.read(min(chunk, size - done))
            if not data:
                raise IOError(f"Lectura vacía en {part.name} ({done}/{size} bytes)")
            dst.write(data)
            done += len(data)
    if part.stat().st_size != size:
        raise IOError(f"Tamaño incorrecto en {part.name}: {part.stat().st_size} ≠ {size}")


def fetch_small_hf(name: str, dest_dir: Path = paths.RAW) -> Path:
    out = dest_dir / f"{name}.zip"
    if not out.exists():
        dest_dir.mkdir(parents=True, exist_ok=True)
        f = HttpRangeFile(HF.format(f=f"{name}.zip"))  # por rangos y con reintentos: reanudable
        part = out.with_suffix(".part")
        copy_range(f, 0, f.size, part)
        part.rename(out)
    if sha256(out) != hf_sha256sums()[f"{name}.zip"]:
        out.unlink()
        raise RuntimeError(f"{name}.zip: SHA-256 no coincide")
    return out


def list_tar_members(url: str) -> list[dict]:
    """Recorre las cabeceras ustar del tar remoto con lecturas de 512 bytes (sin bajar el tar)."""
    import tarfile
    f = HttpRangeFile(url)
    out, off = [], 0
    while off + 512 <= f.size:
        f.seek(off)
        hdr = f.read(512)
        if not hdr.strip(b"\0"):
            break
        ti = tarfile.TarInfo.frombuf(hdr, "utf-8", "surrogateescape")
        data_off = off + 512
        if ti.type in (tarfile.XHDTYPE, tarfile.GNUTYPE_LONGNAME):  # cabecera extendida pax/gnu
            f.seek(data_off)
            ext = f.read(ti.size)
            nxt = data_off + ((ti.size + 511) // 512) * 512
            f.seek(nxt)
            real = tarfile.TarInfo.frombuf(f.read(512), "utf-8", "surrogateescape")
            if ti.type == tarfile.GNUTYPE_LONGNAME:
                real.name = ext.rstrip(b"\0").decode()
            else:
                for rec in ext.decode().split("\n"):
                    if " path=" in rec:
                        real.name = rec.split(" path=", 1)[1]
            ti, data_off = real, nxt + 512
        if ti.isfile():
            out.append({"member": ti.name, "offset": data_off, "size": ti.size})
        off = data_off + ((ti.size + 511) // 512) * 512
    return out


def fetch_videos_hf(video_ids: list[str], furniture: str, camera: str, max_gb: float = 5.0,
                    dest: Path = paths.VIDEOS) -> list[dict]:
    url = HF.format(f=f"ikea_asm_RGB_{furniture}_{camera}.tar")
    members = {"/".join(m["member"].split("/")[:2]): m for m in list_tar_members(url)
               if m["member"].endswith(".avi")}
    sel = [members[v] | {"video_id": v} for v in video_ids if v in members]
    total = sum(m["size"] for m in sel) / 1e9
    if total > max_gb:
        raise RuntimeError(f"La selección pesa {total:.2f} GB > presupuesto {max_gb} GB")
    dest.mkdir(parents=True, exist_ok=True)
    log_path = dest / "download_log.json"
    log = json.loads(log_path.read_text()) if log_path.exists() else {}
    f = HttpRangeFile(url)
    for m in sel:
        out = dest / m["video_id"] / camera / "scan_video.avi"
        if out.exists() and out.stat().st_size == m["size"] and m["video_id"] in log:
            continue  # ya descargado y verificado
        out.parent.mkdir(parents=True, exist_ok=True)
        part = out.with_suffix(".part")
        copy_range(f, m["offset"], m["size"], part)  # reanudable y con reintentos
        part.rename(out)
        log[m["video_id"]] = {"path": str(out), "size": m["size"], "sha256": sha256(out),
                              "camera": camera, "source": "hf:NeqCene/ikea_asm"}
        log_path.write_text(json.dumps(log, indent=2))
        print(f"OK {m['video_id']} {m['size'] / 1e6:.0f} MB", flush=True)
    return [log[m["video_id"]] | {"video_id": m["video_id"]} for m in sel]
