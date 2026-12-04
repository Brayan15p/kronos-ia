# Model card — kronos-har pilot v0 (experimental)

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. **Solo investigación. No usar en producción ni comercialmente.**

| Campo | Valor |
|---|---|
| Modelos | `kronos-har-{r3d_18,videomae}-{linear,mstcn}-pilot-v0` |
| Recomendado para pruebas | `videomae+dinov2_mstcn_mt` (mejor Edit, 3 semillas) o `videomae_mstcn` (mejor F1@50); `dinov2_mstcn_mt` es la única cadena con encoder de licencia comercial (Apache-2.0), aunque sigue entrenada con datos NC |
| Tarea | Segmentación temporal de operaciones de ensamblaje en video RGB grabado |
| Entrada | Video (`mp4`, `mov`, `avi`, `mkv`, `webm`); se muestrea a 8 fps en ventanas de 2 s cada 0,5 s |
| Salida | Segmentos `{start_ms, end_ms, duration_ms, label, label_es, confidence, needs_review}` |
| Taxonomía | `ikea_asm_v1.3_33` (33 etiquetas de IKEA ASM; solo 12 aparecen en el piloto) |
| Encoders | R3D-18, Kinetics-400 (torchvision, BSD-3) · VideoMAE-base fine-tuned Kinetics (`MCG-NJU`, rev. `488eb9a0`, **CC BY-NC 4.0**) |
| Cabezas | Lineal · MS-TCN++ (reimplementación propia) |
| Datos de entrenamiento | 11 videos de IKEA ASM, Lack_Side_Table, cámara dev3 (**CC BY-NC 4.0**) |
| Métricas (test oficial, 6 videos) | Ver `AI_EXPERIMENTS.md`. VideoMAE + MS-TCN++: exactitud 82,2 %, F1@50 64,0, Edit 74,6 |
| Dónde están los pesos | `$KRONOS_DATA/models/<id>/head.pt` (fuera de Git; no publicados) |

## Usos previstos
Investigación del semillero, y demostrar el flujo video → operaciones → revisión humana → estudio de tiempos.

## Fuera de alcance
- Procesos industriales reales, otros muebles, otras cámaras u otros entornos: **no generaliza sin
  reentrenar**.
- Decisiones sobre personas: pago, desempeño o sanciones.
- Cualquier uso comercial: las licencias de los datos y de VideoMAE lo impiden.

## Limitaciones y riesgos
- 11 videos de entrenamiento y una sola semilla, así que las métricas tienen alta varianza.
- Las clases raras no se reconocen (F1 = 0 para `flip table top`, `tighten leg` y `push table`).
- La traducción al español es una propuesta sin validar. No hay mapeo a therbligs.
- Los AVI de IKEA usan un códec que el navegador no reproduce: el reproductor del panel puede verse
  negro, pero el análisis funciona igual. Con MP4 (H.264) sí se ve.
- Se abstiene (`needs_review`) cuando la confianza media del segmento es menor que τ, calibrado en
  validación.

## Publicación
No se publica en Hugging Face ni en GitHub: el modelo se entrenó con datos CC BY-NC. Publicarlo
requiere autorización y una revisión de licencias.
