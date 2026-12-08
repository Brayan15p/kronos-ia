/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect, beforeEach } from "vitest";
import { CORE_MODULES, isAdvancedEnabled, isModuleVisible, setAdvancedEnabled } from "@/lib/modules";

describe("foco en Vision AI", () => {
  beforeEach(() => localStorage.clear());

  it("por defecto solo muestra los 5 módulos del alcance (sin cronómetro)", () => {
    expect(isAdvancedEnabled()).toBe(false);
    expect(CORE_MODULES).toHaveLength(5);
    expect(isModuleVisible("timer", false)).toBe(false);
    expect(isModuleVisible("steps", false)).toBe(true);
    expect(isModuleVisible("sop", false)).toBe(true);
    expect(isModuleVisible("report", false)).toBe(true);
    expect(isModuleVisible("vision-ai", false)).toBe(true);
    expect(isModuleVisible("montecarlo", false)).toBe(false);
    expect(isModuleVisible("sgsst", false)).toBe(false);
  });

  it("el interruptor de módulos avanzados muestra todo y se recuerda", () => {
    setAdvancedEnabled(true);
    expect(isAdvancedEnabled()).toBe(true);
    expect(isModuleVisible("montecarlo", isAdvancedEnabled())).toBe(true);
    setAdvancedEnabled(false);
    expect(isAdvancedEnabled()).toBe(false);
  });
});
