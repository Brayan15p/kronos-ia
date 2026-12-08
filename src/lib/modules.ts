/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Foco del producto: Vision AI. Los módulos fuera de alcance se ocultan (no se borran) y vuelven
// con el interruptor «Módulos avanzados». Ver docs/ALCANCE_Y_ENTORNOS.md.

/** Módulos visibles por defecto: Vision AI (entrenamiento), pasos, trabajo estándar, reporte y nube.
 * El cronómetro quedó tras «Módulos avanzados» (2026-12-08). */
export const CORE_MODULES = ["vision-ai", "steps", "sop", "report", "cloud"] as const;
export const DEFAULT_MODULE = "vision-ai";
export const ADVANCED_KEY = "kronos.modulosAvanzados";

export function isAdvancedEnabled(): boolean {
  try {
    return localStorage.getItem(ADVANCED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAdvancedEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(ADVANCED_KEY, "1");
    else localStorage.removeItem(ADVANCED_KEY);
  } catch {
    /* almacenamiento no disponible: el cambio dura solo esta sesión */
  }
}

export function isModuleVisible(id: string, advanced: boolean): boolean {
  return advanced || (CORE_MODULES as readonly string[]).includes(id);
}
