# Entrenamiento de acciones (therbligs) con IKEA ASM — semillero de investigación

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Uso **solo de investigación**:
> IKEA ASM es CC BY-NC-SA (no comercial). No llevar este modelo a producción comercial.

Entrena un clasificador que, a partir de **32 cuadros de esqueleto** (los mismos puntos que da
MediaPipe en Kronos), predice el therblig: alcanzar, agarrar, mover, ensamblar, posicionar,
soltar, inspeccionar, esperar u otro. Entrena con pose, no con video: el modelo pesa ~400 KB y
puede correr en el navegador (ONNX Runtime Web), así el video no sale del dispositivo.

## Pasos

```bash
pip install -r requirements.txt
# 1. Prueba rápida sin datos (verifica que todo corre)
python train.py --synthetic --epochs 5
# 2. Descarga IKEA ASM (annotations + pose 2D) a una carpeta, p. ej. ~/ikea_asm
#    Drive: https://drive.google.com/drive/folders/1xkDp--QuUVxgl4oJjhCDb2FWNZTkYANq
python prepare.py --root ~/ikea_asm --out data/ikea_windows.npz
# 3. Entrenar (GPU recomendada: Colab gratis basta)
python train.py --data data/ikea_windows.npz --epochs 40 --out out
```

Salida en `out/`: `action_net.onnx` (modelo), `action_net.pt` (pesos) y `action_net.json`
(clases, orden de articulaciones MediaPipe, normalización y exactitud de validación).

## Decisiones de diseño

- **Mapeo de pose** (`common.py`, `JOINTS`): 17 articulaciones comunes a OpenPose BODY_25 y
  MediaPipe Pose. En el navegador hay que tomar los puntos en el orden `mediapipe_joints`.
- **Normalización**: centro en la cadera y escala por el ancho de hombros, igual en
  entrenamiento y en inferencia, para no depender de la cámara.
- **Acciones → therbligs** (`to_therblig`): por palabras clave. Revisa la distribución que imprime
  `prepare.py` y ajusta las reglas: es la principal decisión metodológica del estudio.
- **Validación separada por video**, no por ventana, para evitar fuga de datos.
  Se reporta la **exactitud balanceada**, porque las clases están desbalanceadas.

## Siguientes pasos de investigación

1. Línea base: comparar con las reglas actuales de `src/components/VisionAI/` (therbligs).
2. Matriz de confusión por therblig y análisis de errores.
3. Generalización: entrenar con IKEA ASM y probar con videos propios del semillero.
4. Integración en Kronos (`onnxruntime-web`) detrás de una opción experimental.
