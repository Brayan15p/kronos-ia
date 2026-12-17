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
| Sincronizar con Hugging Face | `python -m kronos_ai.cli pull` / `push -m "mensaje"` (requiere `HF_TOKEN` y `KRONOS_HF_REPO`) |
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

## GPU gratis (Kaggle y Colab) + Hugging Face como almacén
`notebooks/kaggle_training.ipynb` y `notebooks/colab_training.ipynb` ejecutan el mismo código del repo (rama `main`).

| Pieza | Dónde | Costo |
|---|---|---|
| Cómputo | Kaggle (~30 h GPU/semana, sesiones de 12 h) y Colab (T4 sin cupo garantizado) | Gratis |
| Videos | Espejo público `NeqCene/ikea_asm` (206,8 GB de RGB): se leen por rangos, no se guardan | Gratis |
| Características, checkpoints, modelos | Dataset **privado** de Hugging Face (`KRONOS_HF_REPO`), una carpeta por corrida | Gratis (100 GB privados) |

Abrir con un clic (también desde Kronos → Vision AI → «Probar el modelo»):
[Kaggle](https://www.kaggle.com/kernels/welcome?src=https://github.com/Brayan15p/kronos-ia/blob/main/ai/notebooks/kaggle_training.ipynb) ·
[Colab](https://colab.research.google.com/github/Brayan15p/kronos-ia/blob/main/ai/notebooks/colab_training.ipynb).

Configuración: solo el secreto `HF_TOKEN` (permiso *Write*) en Kaggle (*Add-ons → Secrets*) o Colab (🔑). El dataset
privado `<tu usuario>/kronos-data` sale del token; no hay que escribir el usuario. `MODO = 'modelo'` (por defecto)
entrena solo el modelo que usa Kronos (manos + MS-TCN++ multitarea) y lo deja listo para descargar; `'completo'` repite
la comparación de todos los encoders. Cada paso termina con `python -m kronos_ai.cli push`; al empezar,
`pull` trae lo ya calculado. Si una sesión se corta, *Run all* otra vez (en Kaggle o en Colab) retoma donde quedó.

Corridas:
- `configs/pilot_lack_side_table.yaml`: 20 videos, con tasa fija para compararse 1 a 1 con las corridas del 2026-12-04.
- `configs/lack_side_table_dev3_completo.yaml`: Lack_Side_Table / dev3 completo, 16,8 GB.
- `configs/todos_los_muebles_dev3.yaml`: los 4 muebles de IKEA ASM (mesa auxiliar, mesa de centro, mueble de TV y
  cajonera), con 20 de entrenamiento y 8 de test por mueble. IKEA ASM **no tiene sillas**.

### Subir la precisión (`MODO = 'mejorado'`)
Suma **V-JEPA 2** (Meta, MIT, uso comercial; `facebook/vjepa2-vitl-fpc64-256`) sobre el mismo recorte de manos:
un encoder de *video* que capta el movimiento, lo que a DINOv2 (por cuadro) le falta para separar operaciones
parecidas. Una sola pasada de detección produce `hands_dino`, `pose` y `hands_vjepa2`; luego se entrenan con la
misma cabeza (MS-TCN++ multitarea) cuatro variantes y el paso 7 las ordena por F1@50 de test:
`hands_dino` (actual), `hands_dino+pose`, `hands_vjepa2` y `hands_vjepa2+hands_dino+pose`.
`python -m kronos_ai.cli extract --encoder hands_vjepa2` hace la extracción a mano. V-JEPA 2 ViT-L no corre en el
navegador: si gana, se sirve desde una API (p. ej. Modal) o se destila a la cabeza que sí corre allí.
La palanca más grande sigue siendo **más video**: `piloto` usa 14 videos de entrenamiento; `lack_side_table_dev3_completo`, ~65.

### Ver el entrenamiento en vivo
- **En el notebook:** cada paso muestra su salida mientras corre; el entrenamiento escribe una línea por época
  (pérdida, exactitud y F1@50 de validación, tiempo restante). Al final, el paso 7 dibuja las curvas y explica los números.
- **Desde el celular (opcional):** crea una cuenta gratis en Weights & Biases, copia tu clave en
  <https://wandb.ai/authorize> y guárdala como secreto `WANDB_API_KEY` junto a `HF_TOKEN`. El notebook imprime el
  enlace (proyecto `kronos-vision`). Si la sesión se corta y retomas, la gráfica sigue en la misma página.
- **Colab:** sin W&B, el paso 1b abre TensorBoard dentro del notebook.
- **Kaggle en segundo plano:** *Save Version → Save & Run All* corre hasta 12 h sin la pestaña abierta.

Por época se registran la tasa de aprendizaje (ReduceLROnPlateau), el error de entrenamiento y de validación, la
exactitud y F1/Edit de validación. `python -m kronos_ai.report` deja `runs/kronos_vision_resultados.json`, que
se carga en Kronos → Vision AI → «Cargar resultados».
