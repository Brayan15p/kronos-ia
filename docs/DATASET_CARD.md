# Dataset card — piloto IKEA ASM para Kronos

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. **Uso de investigación (semillero INSPIRA).**

## Fuente y licencia
- **IKEA ASM** (Ben-Shabat et al., WACV 2021). Datos y benchmarks: **CC BY-NC 4.0** (no comercial).
  Código oficial (`github.com/IkeaASM/IKEA_ASM_Dataset`): MIT.
- Las anotaciones se bajaron de la fuente oficial (Google Drive de ANU, enlace del README oficial).
- Los videos se bajaron del espejo `huggingface.co/datasets/NeqCene/ikea_asm`, porque Drive
  respondía "cuota excedida". **Procedencia verificada:** el `action_annotations.zip` del espejo
  tiene el mismo SHA-256 que el oficial (`8f1645f3…`), y el tar `Lack_Side_Table_dev3` suma
  exactamente los bytes de esos videos en el zip oficial (16 848 516 250). Cada video descargado
  tiene su SHA-256 en `$KRONOS_DATA/videos/download_log.json`.
- **Nada de esto está en Git:** videos, características y modelos viven en `$KRONOS_DATA`
  (por defecto `~/kronos_data`).

## Formatos reales verificados
| Archivo | Contenido |
|---|---|
| `gt_segments.json` (v1.3) | 371 ensamblajes; `subset` = training/testing (split oficial); `annotation` = lista de `{label, segment:[ini, fin]}` |
| `gt_action.npy` | dict con `scan_name` y `gt_labels` por cuadro (no usado: se deriva lo mismo de los segmentos) |
| `ikea_annotation_db_full` | SQLite: 1114 videos (3 cámaras × ensamblaje), `nframes`, 17 acciones atómicas, 17 763 anotaciones verbo+objeto |

- **Intervalos:** índices de cuadro **inclusivos** en ambos extremos y contiguos. Verificado en los
  20 videos: cuadros decodificados = `nframes` de la base = último cuadro anotado + 1. Por eso
  `end_ms = (end_frame + 1) / fps`.
- **FPS:** 25,0 en los 20 videos, medido con PyAV (no se asumió).
- **Fondo:** la etiqueta oficial `NA` (sin acción) es la clase 0. `other` es una acción real distinta y
  **no** se mezcla con el fondo.
- **Taxonomía:** 33 etiquetas (`ikea_asm_v1.3_33`); en el piloto aparecen 12.

## Selección del piloto
- Mueble `Lack_Side_Table`. Cámara `dev3`, la única del archivo oficial "RGB_top" (`ikea_asm_dataset_RGB_top.zip`); el nombre lo indica, y la base de anotaciones lista dev3 para cada ensamblaje.
- Los 14 videos de *training* y los 6 de *testing* más livianos (presupuesto de 5 GB; se usaron 2,35 GB).
- Validación derivada **solo** de *training*, agrupando por sujeto: train 11, validación 3, test 6.
- Pruebas contra fuga de datos (`ai/tests/test_dataset.py`): un ensamblaje no puede aparecer en dos
  splits, y un sujeto no puede estar en train y validación a la vez.

## Estadísticas (piloto)
| Split | Videos | Segmentos | Horas |
|---|---|---|---|
| train | 11 | 203 | 0,252 |
| validation | 3 | 60 | 0,089 |
| test | 6 | 133 | 0,147 |

- Validación de anotaciones: 0 intervalos inválidos, 0 solapes, 0 huecos.
- Desbalance fuerte: `spin leg` ocupa la mayor parte del tiempo, y hay clases con 1–4 segmentos
  (`tighten leg`, `push table`, `flip table top`, `lay down leg`). Las métricas por clase de esas clases
  no son fiables.
- Detalle por clase en `$KRONOS_DATA/dataset_stats.json`; el manifiesto está en `manifest.parquet` y `.csv`.

## Limitaciones
Es un solo mueble, una sola cámara y pocos sujetos, en un entorno de laboratorio doméstico. No
representa procesos industriales. Las traducciones al español de las etiquetas son una propuesta sin
validar, y no se asume ninguna correspondencia con therbligs.
