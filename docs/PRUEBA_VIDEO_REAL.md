# Prueba con video real — IA en el navegador (`?ops=1`)

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Fecha: 2026-12-08. Video de IKEA ASM (CC BY-NC 4.0, solo investigación).

## Qué se probó
- **Video:** IKEA ASM `Lack_Side_Table/0007_black_table_02_01_2019_08_16_13_18`, cámara `dev3`, 78 s.
  Una persona arma una mesa de 4 patas: son **4 ciclos** de «tomar pata → alinear tornillo → enroscar pata → girar mesa».
  Se convirtió a MP4 de 960 px.
- **Referencia:** las anotaciones oficiales de IKEA ASM, hechas por personas.
- **Pipeline:** «Operaciones en el navegador»: MediaPipe para las manos, DINOv2-small con WebGPU y kNN con ciclos de referencia.
  Los pasos del estudio se configuraron con las 4 operaciones reales.
- **Evaluación:** con `kronos_ai.evaluation.metrics`, **solo sobre la parte del video que el modelo no vio** (después de los ciclos marcados como referencia), con pasos de 0,25 s.

## Resultados
| | 1 ciclo de referencia | 2 ciclos de referencia |
|---|---|---|
| Exactitud por instante | 15 % | 22 % |
| F1@50 (operaciones bien encontradas y bien cortadas) | 0 | 20 |
| Recall de segmentos @50 | 0 % | 12,5 % |
| Edit (orden de las operaciones) | 18 | 25 |
| Fronteras a ±1 s | 25 % | 44 % |
| Segmentos predichos ÷ reales | 0,18 | 0,25 |
| Error en tiempo de ciclo | 91 % | 93 % |
| Error mediano de tiempo por operación | 100 % | 100 % |

- **Rendimiento:** 78 s de video se analizaron en 16 s (unas 5 veces tiempo real) con WebGPU fp16, a unos 53 ms por instante.
- **Manos:** MediaPipe **no detectó manos en el 0 % del video**.

## Qué significa
1. **No generaliza con este encuadre.** Copia bien los ciclos marcados, pero en los demás casi todo sale «sin paso».
   Hoy no sirve para tomar tiempos de un ciclo que no se marcó.
2. **Causa probable:** `dev3` es un plano general de la sala y la persona ocupa una fracción pequeña del cuadro.
   Al no detectar manos, se usa el cuadro completo, y el embedding queda dominado por el fondo y por la posición de la mesa, que cambia cuando se gira.
3. **No es el caso de uso previsto,** que es una cámara cerca del puesto con las manos visibles.
   Aun así, la prueba muestra que no hay que confiar en el resultado cuando la detección de manos es baja. La app ya avisa de eso.

## Próximos pasos
- Repetir la prueba con un video cercano al puesto, de un celular o de otra cámara de IKEA.
- Bloquear el envío al estudio, o pedir revisión obligatoria, cuando las manos se ven en menos del 50 % del video.
- Recortar a la persona (detector de personas o pose) antes de DINOv2, como la foveación del pipeline de Python, que subió F1@50 de 43,5 a 58,2.
- Comparar contra el modelo entrenado (MS-TCN sobre `hands_dino`) cuando termine la corrida en Kaggle.

## Probar el modelo en Vision AI (2026-12-08)

Vision AI → «Probar el modelo» tiene cuatro pasos:
1. Qué se arma.
2. Modelo.
3. Video: cámara, archivo o el video de prueba.
4. Operaciones reconocidas.

El **video de prueba** es `Lack_Side_Table/0024_black_table_04_02_2019_08_20_11_12`, de la cámara dev3:
- 78,8 s, del split **de prueba** de IKEA ASM;
- recodificado a 960×540 (0,9 MB) en `public/demo/`;
- viene con sus 17 tramos anotados.

**Modo por referencia** (sin entrenar), en Chrome con WebGPU:
- Enseñado solo con la primera pata (Tomar pata 2,0 s, Enroscar pata 4,12–18,68 s).
- Reconoció la segunda «Tomar pata» y parte de los giros siguientes.
- Coincide con la anotación el **54,4 %** del tiempo. La cifra está inflada porque incluye el tramo enseñado.
- MediaPipe detectó manos en menos de la mitad de los cuadros (vista lejana).

**Modelo entrenado:** se probó el circuito completo con un modelo de **pesos al azar**, no incluido en el repositorio:
- carga del JSON;
- recorte de codos y muñecas;
- DINOv2 en WebGPU;
- cabeza ONNX en WASM;
- tramos.

El paso de muestreo tomó unos 35 s para 630 cuadros. La precisión real se medirá con el primer modelo entrenado en Kaggle (`kronos_modelo_hands_dino_mstcn_mt.json`).

**Paridad con el entrenamiento:**
- las ventanas son idénticas a `windows()` (prueba en Python y en vitest);
- la cabeza ONNX da las mismas probabilidades que PyTorch (diferencia menor a 1e-5).

Diferencias conocidas:
- el detector es MediaPipe Pose, no Keypoint R-CNN; ambos usan los mismos codos y muñecas, con el mismo margen;
- el cuadro se muestrea a un máximo de 640 px de ancho, no a 480 px de alto.

La cámara se probó solo en código: la grabación a WebM se analiza como un video.
