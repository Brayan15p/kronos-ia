# Kronos Intelligence Engine (`ai/`) — experimental

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Investigación (IKEA ASM y VideoMAE: CC BY-NC 4.0).

Reconoce operaciones humanas en video grabado y devuelve una línea de tiempo con inicio, fin,
duración y confianza por segmento. Ver `docs/AI_ARCHITECTURE.md` y `docs/AI_EXPERIMENTS.md`.

## Instalación (entorno aislado)
```bash
cd ai
python -m venv .venv && . .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu   # o la build CUDA
pip install -e ".[train,dev]" remotezip
```
Los datos van **fuera del repo**, en `KRONOS_DATA` (por defecto `~/kronos_data`).

## Comandos
| Paso | Comando |
|---|---|
| Diagnóstico | `python -m kronos_ai.cli diagnose` |
| Descarga (anotaciones + 20 videos, ≤ 5 GB) | `python -m kronos_ai.cli download` |
| Preparación (manifiesto, splits, fuga, estadísticas) | `python -m kronos_ai.cli prepare` |
| Características | `python -m kronos_ai.cli extract --encoder r3d_18` (o `videomae`) |
| Smoke test (sobreajuste) | `python -m kronos_ai.cli train --encoder r3d_18 --model linear --smoke` |
| Entrenamiento y evaluación | `python -m kronos_ai.cli train --encoder r3d_18 --model mstcn` |
| Tabla comparativa | `python -m kronos_ai.report` |
| Inferencia | `python -m kronos_ai.cli infer video.mp4 --model-dir ~/kronos_data/models/r3d_18_mstcn` |
| API local | `python -m kronos_ai.cli serve` → http://127.0.0.1:8765/docs |
| Pruebas | `python -m pytest -q` |

En redes con lista blanca, `HF_HUB_DISABLE_XET=1` hace que Hugging Face descargue por su CDN normal.

## Ver el panel en Kronos
1. Inicia la API: `python -m kronos_ai.cli serve`.
2. Inicia la app: `npm run dev`. En la consola del navegador:
   `localStorage.setItem('kronos.experimental.operations','1')`, y recarga.
3. Vision AI → "Reconocimiento de operaciones — Experimental".

## GPU gratis
`notebooks/kaggle_training.ipynb` y `notebooks/colab_training.ipynb` ejecutan el mismo código del repo.
