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
