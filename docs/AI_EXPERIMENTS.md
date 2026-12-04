# Experimentos de IA — piloto IKEA ASM (Lack_Side_Table, cámara dev3)

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Ejecutados el 2026-12-04 en CPU (4 núcleos, sin GPU).
> Todos los números salen de `$KRONOS_DATA/runs/*/results.json`. Lo que no se corrió dice **NO EJECUTADO**.

## Montaje común
- Datos: 11 videos de entrenamiento, 3 de validación (derivados de *training*, por sujeto) y **6 de test
  oficial**. Son 1060 pasos de 0,5 s en test.
- Ventanas de 2 s con 16 cuadros, desplazamiento de 0,5 s y semilla 42. Los encoders están
  **congelados**.
- Métricas sobre la rejilla de 0,5 s. F1@k y Edit excluyen el fondo (`NA`), como en MS-TCN.
- Early stopping por F1@25 + exactitud en **validación**. El test se evalúa una sola vez.
- **Una sola semilla**: no se midió la varianza entre corridas. Con 6 videos de test, diferencias de
  pocos puntos no son concluyentes.

## Resultados en el test oficial (6 videos)

| Experimento | Exactitud | F1 macro* | F1@10 | F1@25 | F1@50 | Edit | Error de frontera | MAE duración | Entrenamiento |
|---|---|---|---|---|---|---|---|---|---|
| R3D-18 + lineal | 75,7 % | 0,27 | 43,6 | 39,1 | 29,9 | 42,1 | 1,14 s | 1,69 s | 0,9 s |
| R3D-18 + lineal + moda(5) | 75,7 % | 0,26 | 40,3 | 31,9 | 22,7 | 37,5 | 0,95 s | 1,37 s | — |
| R3D-18 + MS-TCN++ | 78,3 % | 0,36 | 70,7 | 58,9 | 46,5 | 70,6 | 0,83 s | 1,09 s | 12,4 s |
| VideoMAE + lineal | 77,9 % | 0,33 | 64,4 | 60,5 | 47,3 | 53,9 | 0,60 s | 0,97 s | 3,0 s |
| VideoMAE + lineal + moda(5) | 77,9 % | 0,33 | 72,1 | 67,4 | 52,0 | 60,4 | 0,65 s | 1,04 s | — |
| **VideoMAE + MS-TCN++** | **82,2 %** | **0,42** | **81,2** | **77,4** | **64,0** | **74,6** | **0,57 s** | **0,80 s** | 28,1 s |
| Referencia oficial I3D (IKEA ASM) | NO EJECUTADO (Drive: cuota excedida) | | | | | | | | |
| ASFormer | NO EJECUTADO | | | | | | | | |
| Ajuste fino de R3D-18 o VideoMAE | NO EJECUTADO (requiere GPU) | | | | | | | | |

\* F1 macro sobre las 9 clases presentes en test. El error de frontera y el MAE de duración se calculan
sobre los segmentos emparejados con IoU ≥ 0,5 (24 a 54 según el modelo).

![Comparación](img/ai-comparacion-piloto.png)

### Prueba de sobreajuste (smoke test)
Con 1 video, entrenando y evaluando sobre él mismo, la cabeza lineal llega a 96,6 % (R3D-18) y
100 % (VideoMAE). Solo demuestra que las etiquetas, las ventanas y el entrenamiento están bien
conectados; **no** es evidencia de generalización.

### Abstención (umbral elegido en validación para 80 % de cobertura)
| Modelo | τ | Cobertura en test | Exactitud de lo aceptado | Exactitud de lo que se abstuvo |
|---|---|---|---|---|
| R3D-18 + MS-TCN++ | 0,53 | 78,8 % | 89,2 % | 37,8 % |
| VideoMAE + lineal | 0,72 | 82,0 % | 87,6 % | 34,0 % |
| VideoMAE + MS-TCN++ | 0,97 | 73,5 % | 93,7 % | 50,2 % |

La abstención separa bien los aciertos de los errores. La cobertura en test cae bajo el 80 % objetivo:
hay desplazamiento de distribución entre los 3 videos de validación y los 6 de test.

### Por clase (VideoMAE + MS-TCN++)
| Clase | Precisión | Recall | F1 | Pasos en test |
|---|---|---|---|---|
| spin leg | 0,94 | 0,96 | 0,95 | 703 |
| flip table | 0,72 | 0,88 | 0,79 | 58 |
| pick up leg | 0,48 | 0,73 | 0,58 | 59 |
| align leg screw with table thread | 0,56 | 0,53 | 0,54 | 53 |
| NA (fondo) | 0,57 | 0,52 | 0,54 | 133 |
| rotate table | 0,73 | 0,28 | 0,40 | 29 |
| flip table top | 0 | 0 | 0 | 16 |
| tighten leg | 0 | 0 | 0 | 8 |
| push table | 0 | 0 | 0 | 1 |

Las clases que fallan tienen entre 0 y 4 segmentos en entrenamiento: `flip table top` no aparece en
train. **La exactitud global está inflada por `spin leg`, que ocupa el 66 % del tiempo.** Para comparar
modelos, conviene mirar F1@k, Edit y el F1 macro.

## Conclusiones
1. Con los encoders congelados, **el modelo temporal pesa más que el encoder**: MS-TCN++ sube Edit en
   +28 puntos con R3D-18 y +21 con VideoMAE frente a la cabeza lineal.
2. VideoMAE supera a R3D-18 con ambas cabezas, pero cuesta ~4× más extraer características en CPU
   (60 min frente a ~16 min para 20 videos) y su licencia es **no comercial**.
3. El suavizado simple (moda de 5) ayuda a VideoMAE + lineal, pero empeora a R3D-18 + lineal.
4. Un ejemplo real de análisis por la API (video de test `0024_black_table`, 79 s) recupera la secuencia
   tomar pata → alinear → enroscar ×4 → voltear mesa, con fronteras dentro de ~1–2 s.

## Consumo de recursos
| Tarea | Tiempo (CPU, 4 núcleos) | RAM |
|---|---|---|
| R3D-18, 20 videos (~29 min de video) | ~16 min | < 1 GB |
| VideoMAE-base, 20 videos | 59,7 min | ~0,8 GB pico |
| Cabezas (entrenamiento) | 0,9–28 s | < 1 GB |
| Inferencia de la cabeza MS-TCN++ | ~5,6 ms por video | — |
| Caché de características | R3D-18 3,2 MB · VideoMAE 4,9 MB (FP16) | — |
| VRAM | no aplica (sin GPU) | — |

## Reproducir
```bash
cd ai && python -m kronos_ai.cli download && python -m kronos_ai.cli prepare
python -m kronos_ai.cli extract --encoder r3d_18 && HF_HUB_DISABLE_XET=1 python -m kronos_ai.cli extract --encoder videomae
for e in r3d_18 videomae; do for h in linear mstcn; do python -m kronos_ai.cli train --encoder $e --model $h; done; done
python -m kronos_ai.report
```

## Siguientes pasos ejecutables
1. Varias semillas (3–5) para medir varianza; es barato sobre las características cacheadas.
2. Kaggle T4: VideoMAE sobre los 96 videos de Lack_Side_Table y un ajuste fino parcial.
3. ASFormer como segunda cabeza temporal.
4. Reintentar el I3D oficial cuando Drive libere la cuota, para tener la referencia del artículo.
5. Grabar y etiquetar con el panel de revisión un primer proceso industrial propio.
