/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect, vi } from "vitest";

const init = vi.fn();
vi.mock("@sentry/react", () => ({ init }));

async function load(dsn: string) {
  vi.stubEnv("VITE_SENTRY_DSN", dsn);
  vi.resetModules();
  return import("@/lib/monitoring");
}

describe("monitoreo de errores", () => {
  it("sin VITE_SENTRY_DSN no carga Sentry ni envía nada", async () => {
    init.mockClear();
    const m = await load("");
    expect(await m.initMonitoring()).toBe(false);
    expect(init).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("con VITE_SENTRY_DSN lo inicia sin trazas de rendimiento", async () => {
    init.mockClear();
    const m = await load("https://clave@o0.ingest.sentry.io/1");
    expect(await m.initMonitoring()).toBe(true);
    expect(init).toHaveBeenCalledWith(expect.objectContaining({
      dsn: "https://clave@o0.ingest.sentry.io/1", tracesSampleRate: 0,
    }));
    vi.unstubAllEnvs();
  });
});
