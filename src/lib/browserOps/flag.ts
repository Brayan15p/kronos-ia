/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Bandera del reconocimiento de operaciones en el navegador (beta). Apagada por defecto.
// Se enciende con VITE_EXPERIMENTAL_BROWSER_OPS=true en Vercel (por entorno) o, en un navegador,
// con ?ops=1 en la URL (queda recordado) o localStorage "kronos.experimental.browserOps" = "1".
export const BROWSER_OPS_FLAG_KEY = "kronos.experimental.browserOps";

export function isBrowserOpsEnabled(): boolean {
  if (import.meta.env.VITE_EXPERIMENTAL_BROWSER_OPS === "true") return true;
  try {
    const param = new URLSearchParams(window.location.search).get("ops");
    if (param === "1") localStorage.setItem(BROWSER_OPS_FLAG_KEY, "1");
    if (param === "0") localStorage.removeItem(BROWSER_OPS_FLAG_KEY);
    return localStorage.getItem(BROWSER_OPS_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}
