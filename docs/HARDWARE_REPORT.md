# Reporte de hardware — Kronos Intelligence Engine

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Medido el 2026-12-04 por Claude Code.

## Dónde se ejecutó

La sesión corrió en un **contenedor en la nube de Claude Code**, no en tu computador: no había ninguna
máquina tuya conectada (Remote Control), así que no pude auditar tu equipo. Para medir el tuyo,
ejecuta `cd ai && python -m kronos_ai.cli diagnose` (imprime CPU, GPU, VRAM, CUDA/MPS y disco).

| Recurso | Valor medido |
|---|---|
| Sistema operativo | Linux 6.18 (x86_64) |
| CPU | Intel Xeon @ 2,10 GHz, 4 núcleos |
| RAM | 15 GiB |
| GPU / VRAM | **Ninguna** (sin `nvidia-smi`, sin CUDA, sin ROCm, sin MPS) |
| Disco libre | ~52 GB |
| Python | 3.13.18 (entorno virtual aislado `venv-kronos`) |
| Git / Node / npm | 2.43.0 / 22.23.5 / 10.9.9 |
| FFmpeg | 6.1.1 |
| Docker | 29.9.3 (no se usó) |
| GitHub | conectado (`gh api`), rama `feat/kronos-intelligence-engine` |
| Red | limitada: se creó el entorno `kronos-ia` con acceso solo a Drive, Hugging Face y PyTorch |

## Consumo medido

| Tarea | Tiempo | Memoria |
|---|---|---|
| Descarga selectiva (20 videos, 2,35 GB) | ~15 min | — |
| R3D-18 (Kinetics), 20 videos, CPU | 30–60 s por video (~16 min en total) | < 1 GB |
| VideoMAE-base, 20 videos, CPU | 175–250 s por video (59,7 min en total) | ~0,8 GB pico |
| MS-TCN++ sobre características (11 videos) | 12 s | < 1 GB |
| Inferencia de la cabeza MS-TCN++ | 5,7 ms por video (sin contar el encoder) | — |
| Análisis completo por la API (video de 79 s) | ~1–2 min en CPU | — |

## Estrategia según el hardware

1. **Sin GPU (este entorno):** extraer características una sola vez con encoders congelados
   y entrenar cabezas ligeras (lineal, MS-TCN++) sobre ellas. Es lo que se hizo y cabe en CPU.
2. **Ajuste fino (fine-tuning) de R3D-18 o VideoMAE:** **no** en CPU. Hay que hacerlo en Kaggle
   (T4 gratis, ~30 h/semana) con `ai/notebooks/kaggle_training.ipynb`, o en Colab con
   `colab_training.ipynb`.
3. **Más datos (todo Lack_Side_Table u otros muebles):** también en Kaggle; la descarga selectiva
   funciona igual y la caché de características evita repetir trabajo.
