# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Descargas por rango: una conexión cortada a mitad no debe tumbar la corrida ni corromper el video."""
import http.client
import io

from kronos_ai.datasets import download

DATA = bytes(range(256)) * 400  # 102 400 bytes


class _Resp:
    def __init__(self, body, cortar=False):
        self.body, self.cortar = body, cortar

    def read(self):
        if self.cortar:
            raise http.client.IncompleteRead(b"", len(self.body))
        return self.body


def _rango(rng):
    a, b = rng.split("=")[1].split("-")
    return DATA[int(a):int(b) + 1]


def _archivo(monkeypatch, fallos):
    f = download.HttpRangeFile.__new__(download.HttpRangeFile)
    f.url, f.retries, f.pos, f.size = "https://x", 4, 0, len(DATA)
    estado = {"fallos": fallos}

    def get(rng):
        if estado["fallos"]:
            estado["fallos"] -= 1
            return _Resp(_rango(rng), cortar=True)
        return _Resp(_rango(rng))
    monkeypatch.setattr(f, "_get", get)
    monkeypatch.setattr(download.time, "sleep", lambda s: None)
    return f


def test_lectura_cortada_se_reintenta(monkeypatch):
    f = _archivo(monkeypatch, fallos=2)
    f.seek(1000)
    assert f.read(5000) == DATA[1000:6000]


def test_copia_reanuda_y_cuenta_lo_que_llega(tmp_path, monkeypatch):
    class Corto(io.RawIOBase):  # devuelve menos bytes de los pedidos
        pos = 0
        def seek(self, p, w=0): self.pos = p
        def read(self, n): d = DATA[self.pos:self.pos + min(n, 777)]; self.pos += len(d); return d
    part = tmp_path / "v.part"
    part.write_bytes(DATA[100:600])  # ya había una parte descargada
    download.copy_range(Corto(), 100, 50_000, part, chunk=4096)
    assert part.read_bytes() == DATA[100:50_100]
