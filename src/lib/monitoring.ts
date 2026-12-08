/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Monitoreo de errores con Sentry. Solo se activa si existe VITE_SENTRY_DSN: sin ella no se
// descarga el SDK ni se envía nada. Nunca se envían video, imágenes ni datos del estudio:
// solo el error, la ruta y el navegador.

export const sentryDsn: string = import.meta.env.VITE_SENTRY_DSN ?? "";

export async function initMonitoring(): Promise<boolean> {
  if (!sentryDsn) return false;
  const Sentry = await import("@sentry/react");
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.VITE_VERCEL_ENV || import.meta.env.MODE,
    tracesSampleRate: 0,
  });
  return true;
}
