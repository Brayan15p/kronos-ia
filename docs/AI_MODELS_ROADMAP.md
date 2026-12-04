# Qué modelos usar en Kronos: de la investigación de arquitecturas a experimentos concretos

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Diciembre de 2026.
> Esta lectura parte de la investigación sobre CNN, ViT, Mamba, visión foveada, memoria y VLM que
> compartió Brayan. **No verifiqué** los preprints de noviembre de 2026 que cita (SeeFine, DuSAM,
> FoVT, etc.): la red de esta sesión no tiene acceso a arXiv. Aquí se usan como hipótesis, no como
> evidencia.

## El problema de Kronos no es clasificar imágenes
Kronos tiene que entender **operaciones en el tiempo**: qué hace la persona, cuándo empieza, cuánto
dura y en qué orden. Eso pide tres piezas, y cada una de la lista encaja en un lugar distinto:

| Pieza | Qué hace | Opciones de la investigación | Estado en Kronos |
|---|---|---|---|
| **Encoder visual** | Convierte cada ventana de video en un vector | CNN 3D (R3D-18), ViT de video (VideoMAE), ViT de imagen (DINOv2/v3), Mamba (VideoMamba, MambaVision), JEPA (V-JEPA 2) | R3D-18 ✔ · VideoMAE ✔ · **DINOv2 ✔ (nuevo)** |
| **Modelo temporal** | Decide la operación en cada instante usando el contexto | TCN (MS-TCN++), Transformer (ASFormer), SSM/Mamba para secuencias largas | MS-TCN++ ✔ · ASFormer pendiente |
| **Conocimiento del proceso** | Lo que ya sabemos de la tarea | Anotaciones jerárquicas, memoria asociativa, pocos ejemplos | **Verbo + objeto ✔ (nuevo)** · "enseñar el método" (DTW) ya existe |

## Lo que se probó (datos reales, ver `AI_EXPERIMENTS.md`)
- **DINOv2-small (Apache-2.0).** Codifica cada cuadro una sola vez. Es la primera opción con licencia
  que **permite uso comercial**.
- **Anotaciones jerárquicas (verbo + objeto).** Salen de la base oficial `ikea_annotation_db_full`:
  las 33 acciones se descomponen en 17 verbos atómicos y 10 objetos, y el modelo aprende los tres
  niveles a la vez. Así comparte lo que aprende entre "tomar pata" y "bajar pata", lo que ayuda a las
  clases raras.
- **Fusión** de VideoMAE y DINOv2 (concatenación de características).

## Recomendación por línea de investigación

| Línea | ¿Sirve a Kronos? | Experimento concreto | Licencia |
|---|---|---|---|
| **Visión foveada** (FoVT, FAVE) | **Sí, mucho. Validado (v3):** F1@50 de 43,5 a 58,2 con el mismo encoder comercial (`AI_EXPERIMENTS.md`) | **Foveación guiada por manos**: MediaPipe (ya en Kronos) localiza las manos, se recorta esa región en alta resolución y se codifica junto con la vista global. Gasta cómputo solo donde ocurre la operación | La de cada encoder |
| **Memoria asociativa** (DuSAM) | **Sí.** Cada planta tiene operaciones propias | **Memoria de operaciones**: guardar embeddings de 1–3 ciclos enseñados por el supervisor y reconocer por vecino más cercano, sin reentrenar. Es la evolución neural del "enseñar el método" con DTW | Propia |
| **Mamba / SSM** | Sí, **en el modelo temporal**: un turno de 8 h son 57 600 pasos de 0,5 s | Cabeza temporal SSM frente a MS-TCN++ en videos largos | Verificar caso por caso (MambaVision: no comercial) |
| **JEPA / world models** (V-JEPA 2) | Sí, a mediano plazo: predecir el siguiente paso y detectar desviaciones del método | Encoder V-JEPA 2 congelado en lugar de VideoMAE | Verificar antes de usar |
| **DINOv3** | Probable mejora sobre DINOv2 | Cambiar `facebook/dinov2-small` por DINOv3 | Licencia propia de Meta: revisar uso comercial |
| **VLM compactos** (Moondream) | Sí, para **objetos y herramientas** con vocabulario abierto ("¿tiene el destornillador?") | Detección de herramientas y piezas como canal extra | Verificar versión y licencia |
| **Test-time training** (ViT³) | Interesante para adaptarse a cada planta y cámara | Investigación, no ahora | — |
| **Neuromórfica** (Prophesee) | Requiere hardware especial | No ahora | — |
| **CNN eficientes** (YOLO26, RF-DETR) | Sí, para **detectar piezas y herramientas** en el dispositivo | Detector de herramientas | YOLO: AGPL (cuidado comercial) · RF-DETR: Apache-2.0 |

## La tesis para Kronos
La ventaja no está en el encoder más grande, sino en **mirar donde trabajan las manos, recordar el
método de cada planta y razonar sobre la secuencia**. Eso combina tres cosas que Kronos ya tiene
(MediaPipe, enseñar el método con DTW y el estudio de tiempos) con tres ideas de la investigación
(foveación, memoria y modelos temporales eficientes).

## Separación académico / comercial
| Uso | Modelos permitidos |
|---|---|
| Investigación (semillero) | Todos, incluidos VideoMAE (CC BY-NC) y los datos de IKEA ASM (CC BY-NC) |
| Producto comercial | DINOv2 (Apache-2.0), R3D-18 (BSD) y cabezas propias, **entrenados con video propio de clientes** con consentimiento. Nunca pesos entrenados con IKEA ASM |
