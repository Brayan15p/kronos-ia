# Arquitectura de IA — Kronos Intelligence Engine (experimental)

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA.

## Objetivo
Que Kronos entienda **qué operación hace una persona, cuándo empieza, cuánto dura y en qué orden**:
segmentación temporal de acciones (*temporal action segmentation*), no solo detección de esqueletos.

## Pipeline
```
Video (local) → PyAV: decodificación por timestamp → muestreo 8 fps, recorte central
  → Encoder congelado (R3D-18 | VideoMAE) sobre ventanas de 2 s cada 0,5 s → embeddings FP16 (caché)
  → Cabeza temporal (lineal | MS-TCN++) → probabilidades por paso de 0,5 s
  → Agrupación en segmentos + abstención por incertidumbre (umbral calibrado en validación)
  → API local (FastAPI, 127.0.0.1) → Panel "Reconocimiento de operaciones — Experimental" en Vision AI
  → Revisión humana (corrección y aprobación) → exportación CSV/JSON → futuro dataset propio
```

| Módulo | Ruta | Responsabilidad |
|---|---|---|
| Datos | `ai/kronos_ai/datasets/` | Descarga selectiva por rangos HTTP (zip de Drive / tar de HF), parser oficial, manifiesto, splits y fuga de datos |
| Video | `ai/kronos_ai/video/` | Probe y decodificación con timestamps reales |
| Características | `ai/kronos_ai/features/` | Encoders congelados y caché con clave = SHA-256 del video + revisión del modelo + parámetros |
| Modelos | `ai/kronos_ai/models/` | Cabeza lineal y MS-TCN++ (reimplementado desde el artículo) |
| Entrenamiento | `ai/kronos_ai/training/` | Semilla, pesos de clase, early stopping, checkpoints reanudables, TensorBoard |
| Evaluación | `ai/kronos_ai/evaluation/` | Exactitud, F1 macro, F1@{10,25,50}, Edit, error de frontera, MAE de duración |
| Inferencia | `ai/kronos_ai/inference/` | Video → segmentos; nunca simula (error `ModelUnavailable`) |
| API | `ai/kronos_ai/api/` | `/health`, `/v1/models`, `/v1/analyses` (+ `/segments`, `DELETE`) |
| UI | `src/components/VisionAI/OperationRecognitionPanel.tsx`, `src/lib/operationRecognition.ts` | Cliente validado con Zod, línea de tiempo, revisión, exportación |

## Decisiones y razones
1. **Encoders congelados más una cabeza temporal.** Con 11 videos de entrenamiento y sin GPU, ajustar
   un encoder de video sobreajusta y no cabe en CPU. Extraer una vez y entrenar cabezas pequeñas sí es
   viable, y es la práctica estándar en segmentación temporal: MS-TCN y ASFormer trabajan sobre
   características I3D precalculadas.
2. **R3D-18 (torchvision, Kinetics-400, BSD-3).** Es la referencia liviana: 33 M parámetros y
   entrada de 112 px, con licencia permisiva. Se usa la normalización oficial de los pesos.
3. **VideoMAE-base fine-tuned Kinetics** (`MCG-NJU/videomae-base-finetuned-kinetics`, revisión
   `488eb9a0`). Es más fuerte, pero su licencia es **CC BY-NC 4.0** (solo investigación). Se carga en
   safetensors.
4. **MS-TCN++ (Li et al., TPAMI 2020).** Se reimplementó desde el artículo, sin copiar código de
   `sj-li/MS-TCN2`, que no declara licencia clara. Usa doble dilatación en la etapa de generación,
   2 etapas de refinamiento y la pérdida CE + T-MSE truncada (λ = 0,15).
5. **Paso temporal de 0,5 s.** Las métricas se calculan sobre esa rejilla, con la etiqueta real del
   cuadro central de cada ventana. Es más grueso que la evaluación por cuadro (25 fps) del artículo
   de IKEA ASM: **los números no son directamente comparables**.
6. **Abstención.** Un segmento cuya confianza media queda bajo τ se marca `needs_review`. τ se elige
   en validación (cobertura objetivo del 80 %); el test nunca se usa para calibrar.
7. **Privacidad.** El video se procesa en el equipo del usuario. La API escucha en `127.0.0.1` y la
   app solo habla con ella; el archivo temporal se borra al terminar el análisis.
8. **Separación de taxonomías.** Las etiquetas IKEA (fuente de verdad), su traducción al español
   (propuesta) y los therbligs u operaciones industriales (sin mapear) se mantienen separados.

## Experimentos oficiales de IKEA ASM (referencia)
El zip `pt_models_action_recognition.zip` (2,35 GB) incluye checkpoints I3D, P3D, C3D, ResNet y
ST-GCN, más sus predicciones (`pred.npy`). Su índice se leyó por rangos, pero la descarga del I3D
`dev3` (72 MB) falló porque **Google Drive devolvió "cuota excedida"**. Además, el checkpoint es un
`.pt` en formato pickle. Bloqueo documentado: se siguió con R3D-18, como estaba previsto.

## Fuentes
- Ben-Shabat et al., *The IKEA ASM Dataset*, WACV 2021 — https://ikeaasm.github.io/
- Tong et al., *VideoMAE*, NeurIPS 2022 — https://github.com/MCG-NJU/VideoMAE
- Li et al., *MS-TCN++*, TPAMI 2020; Farha & Gall, *MS-TCN*, CVPR 2019
- Yi et al., *ASFormer*, BMVC 2021 (comparación pendiente)
- Lea et al., *Temporal Convolutional Networks for Action Segmentation*, 2017 (F1@k, Edit)
- Tran et al., *A Closer Look at Spatiotemporal Convolutions* (R3D), CVPR 2018

## Siguiente evolución
ASFormer como comparación; ajuste fino parcial en Kaggle; más muebles y cámaras; y, sobre todo,
**video industrial propio** etiquetado con el panel de revisión. Es la única vía hacia un modelo
utilizable comercialmente.
