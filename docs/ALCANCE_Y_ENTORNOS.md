# Alcance, servicios y entornos de Kronos IA

> © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Inventario verificado el 2026-12-04
> (código del repositorio + variables de Vercel + cuentas de Supabase y Neon conectadas).

## 1. Alcance (foco: Vision AI)
**Producto:** grabas un proceso manual con el celular y Kronos entrega los tiempos por operación,
la ergonomía (RULA/REBA) y la hoja de trabajo estándar.

| Dentro del alcance (visible) | Fuera por ahora (se oculta, no se borra) |
|---|---|
| Vision AI (+ reconocimiento de operaciones y ergonomía) | Entrada manual, Calidad, Defectos |
| Cronómetro (referencia para validar la IA) | KPI Center, Monte Carlo, Fuga de dinero, Fatiga, Competencias, Secuencia |
| Configuración de pasos | Copiloto, AI Optimizer, Balanceo, Gemelo digital, Incentivos |
| Trabajo estándar (SOP) | Bloque SST completo (6 módulos), Dashboard |
| Reporte PDF | |
| Nube y equipo | |

**Objetivo a 4 semanas:** en un proceso real, Vision AI mide el tiempo de cada operación con
menos de 5 % de error frente al cronómetro.

## 2. Qué servicios usa Kronos HOY (realidad, no intención)
| Servicio | ¿Se usa? | Evidencia | Para qué |
|---|---|---|---|
| **Vercel** (proyecto `kronos-ia`) | **Sí** | Deploys de producción desde `main` | Hosting de la app y de `api/llm-interpret` |
| **Supabase** proyecto `xjftxmmyjvzqtxhlpzoa` | **Sí** (producción) | `supabase/config.toml`; variables `VITE_SUPABASE_*` en Vercel | Login, nube y equipo; función `sst-recommendations` |
| ↳ Ese proyecto **no está en tu cuenta de Supabase** | ⚠ | Tu cuenta solo tiene `atlas` y `ETHER IA` | Lo creó **Lovable Cloud** (la función usa `LOVABLE_API_KEY`). Tú no controlas directamente esa base |
| **OpenRouter** (LLM) | Sí | `OPENROUTER_API_KEY` en Vercel | Interpretación de Monte Carlo y Copiloto (`/api/llm-interpret`) |
| **Lovable AI** | Sí, indirecto | `supabase/functions/sst-recommendations` | Recomendaciones SST con IA |
| **Neon** | **No** | Vercel no tiene `VITE_NEON_*`; tu único proyecto Neon (`zavora`) es de otro producto | Código listo, sin configurar |
| **Hugging Face / Kaggle / Google Drive** | Solo investigación | `ai/` | Datos y modelos del motor de IA (no en producción) |
| **Motor de IA (`ai/`)** | Local / experimental | Panel oculto tras bandera | No está desplegado; corre en el equipo del usuario |

### Consecuencias
- Las **migraciones de la nube** (organizaciones y RLS) se aplican sobre la base de Lovable Cloud.
  Hay que confirmar si se aplicaron; si no, "Nube y equipo" puede fallar en producción.
- Al ocultar el bloque SST, la función `sst-recommendations` (Lovable AI) deja de usarse. Al
  ocultar Monte Carlo y Copiloto, deja de usarse OpenRouter.
- Recomendación: **migrar la base a un proyecto propio** (Supabase o Neon en tu cuenta), con una
  base distinta por entorno (ver §3).

## 3. Entornos y ramas
| Rama | Entorno | URL (Vercel) | Base de datos (objetivo) | Quién fusiona |
|---|---|---|---|---|
| `main` | **Producción** | https://kronos-ia.vercel.app | Proyecto de producción | Solo desde `qa`, con CI en verde y aprobación de Brayan |
| `qa` | **QA / pruebas de aceptación** | kronos-ia-git-qa-brayan15ps-projects.vercel.app | Proyecto o branch de QA | Desde `dev` |
| `dev` | **Desarrollo** | kronos-ia-git-dev-brayan15ps-projects.vercel.app | Proyecto o branch de desarrollo | Desde ramas `feat/*`, `fix/*`, `chore/*` |

**Flujo:** `feat/x` → PR a `dev` → (se prueba en la URL de dev) → PR `dev` → `qa` → (prueba de
aceptación) → PR `qa` → `main` = producción. Los arreglos urgentes (`hotfix/*`) salen de `main` y
se fusionan también en `dev`.

Vercel ya despliega una vista previa por rama. Para que cada entorno use **su propia base y sus
propias claves**, en Vercel → Settings → Environment Variables se definen las variables
`VITE_SUPABASE_*` (u `VITE_NEON_*`) por *Preview branch* (`dev`, `qa`) y por *Production*.

## 4. Lista para tener todo listo
| # | Qué | Quién | Estado |
|---|---|---|---|
| 1 | Crear ramas `dev` y `qa` | Claude | ⚠ Creadas, pero 22 commits por detrás de `main` (los PR #22–#25 fueron directo a `main`). Recomendado: borrarlas y usar las vistas previas por PR de Vercel como QA |
| 2 | Proteger `main` y `qa` (sin push directo; PR con CI en verde) | Brayan en GitHub → Settings → Branches, o Claude si da permiso | Pendiente |
| 3 | Decidir la base: seguir en Lovable Cloud o migrar a un proyecto propio. Recomendado: Supabase propio con un proyecto (o branch) por entorno | Brayan decide | Pendiente |
| 4 | Variables por entorno en Vercel (dev, qa, producción) | Claude, con la base decidida | Pendiente |
| 5 | Ocultar los módulos fuera de alcance tras un interruptor de "módulos avanzados" | Claude | ✅ Hecho (`src/lib/modules.ts`) |
| 6 | Motor de IA en el navegador (Fase A) | Claude | Siguiente |
| 7 | Cuenta de Kaggle (GPU gratis) para reentrenar | Brayan | Pendiente |
| 8 | Video de un proceso real (10–20 ciclos) | Brayan / semillero | Pendiente |
