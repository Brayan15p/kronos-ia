# Registro de agentes de IA

Proyecto de **Brayan Andrés Pedraza Céspedes**. Cada agente de IA que modifique el repositorio
añade una fila al final de esta tabla (ver [AGENTS.md](../AGENTS.md)).

Para ver los commits de cada agente: `git log --grep="^Agent:"` o `git log --format="%h %ad %(trailers:key=Agent,valueonly) %s" --date=short`.

| Fecha | Agente | Rama | Cambio |
|---|---|---|---|
| 2026-10-30 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Encabezados de autoría, AGENTS.md, CLAUDE.md, NOTICE, AUTHORS, CODEOWNERS, registro de agentes y verificación en CI |
| 2026-10-30 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Seguridad (endpoint de IA, RLS en Supabase), ciclos automáticos en Vision AI, plantillas de proceso, respaldo del estudio, navegación por tarea, carga bajo demanda, lint y tests, investigación de mercado y hoja de ruta |
| 2026-10-30 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Lint sin errores, tipos de MediaPipe, worker de Monte Carlo testeable y 31 tests de su matemática; detectó el error del análisis de Sobol |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Cuentas y nube (organización → plantas → estudios, roles, concurrencia optimista), pruebas de permisos en Postgres, prueba de nube en navegador, CI completo y corrección de fuentes |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Ergonomía con confianza: confianza por segmento, detección de vista lateral/frontal, REBA y tests; detectó el error de ángulos del RULA |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | RULA según McAtamney & Corlett (1993) con tablas A/B/C, geometría corporal compartida con REBA y tests de corrección |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Neon como base de datos principal (Neon Auth + Data API), esquema portátil Neon/Supabase y pruebas de permisos en ambos modos |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Paquete SG-SST: evaluaciones, matriz GTC 45:2012, mediciones, plan de acción, PDF de evidencias, CSV y 28 tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Dosis de ruido según Res. 1792/1990 (5 dB), CSV del Centro de Mando con escape correcto, etiquetas sin "Cumple" |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Curva de aprendizaje (Wright) y matriz de competencias ILUO con alertas de entrenamiento y 36 tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Balanceo de línea y yamazumi con riesgo Monte Carlo; batería de 101 pruebas contra producción |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Revisión del experto RULA/REBA (corrección manual, validación cámara vs experto, SG-SST) y 34 tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Texto seguro en todos los PDFs (flechas, ≥, ≤, emojis) con tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Gemelo digital "¿y si…?" sobre el balanceo de línea con 9 tests |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Trabajo estándar (SOP) automático con suplementos OIT, puntos clave, PDF y 23 tests |
| 2026-10-31 | Claude Code (subagente) | `claude-code/upbeat-mccarthy-urf0ml` | Copiloto de planta: 11 detectores con impacto en COP, prioridad de seguridad, narración IA anonimizada y 45 tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Secuencia del método: pasos omitidos/fuera de orden, modo secuencia observada en el cronómetro, asociación con defectos (Fisher) y detector en el Copiloto; 21 tests |
| 2026-10-31 | Claude Code | `claude-code/upbeat-mccarthy-urf0ml` | Pasos automáticos desde el video: enseñar el método en Vision AI y reconocer pasos y omisiones con DTW; 14 tests (incluye flujo completo del panel) |
| 2026-12-03 | Claude Code | `claude-code/youthful-brahmagupta-bnw9v3` | Pipeline de investigación (semillero) para entrenar un clasificador de therbligs con pose de IKEA ASM y exportarlo a ONNX |
| 2026-12-04 | Claude Code | `feat/kronos-intelligence-engine` | Kronos Intelligence Engine (experimental): descarga selectiva de IKEA ASM, manifiesto sin fuga, features R3D-18/VideoMAE, MS-TCN++, métricas de segmentación, API local FastAPI y panel "Reconocimiento de operaciones" detrás de bandera |
| 2026-12-04 | Claude Code | `feat/kronos-ie-v2` | Engine v2: DINOv2 (Apache-2.0), tareas auxiliares verbo+objeto desde la base oficial, fusión VideoMAE+DINOv2, 3 semillas y hoja de modelos (AI_MODELS_ROADMAP.md) |
| 2026-12-04 | Claude Code | `chore/quitar-grullas` | Se quita todo el contenido de la grulla de origami: plantilla, pasos por defecto (ahora ensamble de módulo electrónico), criterios de calidad, defectos, imagen del operario (esquema neutro), PDF y documentos de resultados |
| 2026-12-04 | Claude Code | `feat/foveacion-manos` | Fase 3: foveación guiada por manos (Keypoint R-CNN + DINOv2) y esqueleto como modalidad; 15 corridas (3 semillas). hands_dino: F1@50 43,5 → 58,2 en la cadena comercial |
| 2026-12-04 | Claude Code | `feat/foco-vision-ai` | Foco en Vision AI: 6 módulos visibles por defecto, 21 detrás del interruptor «Módulos avanzados» (sin borrar código) |
| 2026-12-07 | Claude Code | `claude/project-thread-un90rk` | PR 1 del rediseño: fuera Neon, Lovable tagger, lockfiles de bun y 10 dependencias sin uso; notebooks de Kaggle/Colab apuntan a `main`; Vercel Web Analytics y Sentry opcional (`VITE_SENTRY_DSN`) |
| 2026-12-07 | Claude Code | `claude/project-thread-un90rk` | PR 3 del rediseño (detrás de flag `?ops=1`): reconocimiento de operaciones en el navegador con DINOv2-small (transformers.js, WebGPU/WASM), recorte de manos con MediaPipe y memoria de operaciones enseñada con 1 a 3 ciclos; envía ciclos al estudio de tiempos y exporta CSV |
| 2026-12-08 | Claude Code | `feat/entrenamiento-nube` | Entrenamiento reanudable en Kaggle y Colab: notebooks en `main` con 4 encoders (incl. manos+DINOv2), `kronos_ai.hub` (pull/push a dataset privado de HF, sin videos), caché en la extracción de manos y config Lack_Side_Table/dev3 completo |
| 2026-12-08 | Claude Code | `feat/vision-ensamble` | Vision AI solo para ensamble de piezas (sin emociones, rostro ni RULA/REBA en la pantalla ni en el reporte); métricas de éxito para estudio de tiempos en `metrics.py` y metas en `report.py`; prueba con video real de IKEA ASM documentada en docs/PRUEBA_VIDEO_REAL.md |
| 2026-12-08 | Claude Code | `feat/vision-entrenamiento` | Vision AI pasa a ser el tablero de entrenamiento del modelo de ensamble (muebles de IKEA ASM, modelos, resultados verificados, curvas de tasa de aprendizaje, error y exactitud, metas); cronómetro fuera del menú principal; entrenamiento con ReduceLROnPlateau, pérdida de validación y exactitud por época; corrida con los 4 muebles |
| 2026-12-08 | Claude Code | `feat/vision-probar-modelo` | Vision AI: «Probar el modelo» con cámara, video propio o video de prueba de IKEA ASM (split de prueba, anotado); modelo y mueble seleccionables; modelos entrenados exportados a ONNX (`export-web`) y ejecutados en el navegador; modo por referencia sin entrenar |
| 2026-12-08 | Claude Code | `feat/entrenar-un-clic` | Entrenar en un clic: enlaces a Kaggle/Colab y al token de Hugging Face desde «Probar el modelo»; el dataset privado sale del usuario del token (sin editar el notebook); `MODO = 'modelo'` entrena solo manos + MS-TCN++ multitarea y entrega el JSON (pestaña Output en Kaggle, descarga en Colab) |
| 2026-12-08 | Claude Code | `fix/notebook-kaggle-rutas` | Notebooks: `diagnose` crea KRONOS_DATA (Kaggle ya no trae /kaggle/tmp) y el repo se clona en ruta fija con `git pull` si ya existe (re-ejecutar la celda anidaba el repo) |
| 2026-12-09 | Claude Code | `fix/descarga-reintentos` | Descarga por rangos: se reintenta la lectura completa (IncompleteRead en Kaggle), la copia avanza solo por los bytes recibidos y `utility_files` baja por rangos reanudables |
| 2026-12-04 | Claude Code | `docs/alcance` | Inventario real de servicios, alcance centrado en Vision AI, ramas dev/qa y flujo de entornos (docs/ALCANCE_Y_ENTORNOS.md, AGENTS.md) |
| 2026-12-10 | Claude Code | `claude-code/eloquent-einstein-0i0v0y` | Lleva ALCANCE_Y_ENTORNOS a `main` (el PR #16 se fusionó en `dev`) y actualiza su estado: interruptor hecho, dev/qa desfasadas |
| 2026-12-10 | Claude Code | `claude-code/eloquent-einstein-0i0v0y` | Laboratorio de Vision AI: 4 pasos (Videos · Revisar · Modelo · Resultados), biblioteca de videos local (IndexedDB) con carga múltiple y miniaturas, resultados con gráfico y glosario; sin instrucciones duplicadas |
| 2026-12-10 | Claude Code | `claude-code/eloquent-einstein-0i0v0y` | Revisar automático: cola en segundo plano (vectores DINOv2 guardados por video), enseñar los pasos una vez y reconocer los demás videos solos, tablero de revisión con tramos dudosos y corrección con un clic |
| 2026-12-10 | Claude Code | `claude-code/eloquent-einstein-0i0v0y` | Entrenar aquí: cabeza MLP sobre DINOv2 entrenada en el navegador con los videos confirmados, validación por video (F1@50 y exactitud), comparación con referencia y versión activa, historial de versiones y activación solo si mejora |
| 2026-12-10 | Claude Code | claude-code/eloquent-einstein-0i0v0y | Vision AI: análisis en vivo (cuadro, recorte y manos) y gráficas sobre el video al reproducir el resultado |
