/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect } from 'vitest';
import { sessionStats } from '@/lib/visionStats';
import type { VisionSession } from '@/components/VisionAI/types';

const base: VisionSession = { startTime: 0, endTime: 60_000, snapshots: [], therbligs: [] };

describe('indicadores de la sesión de Vision AI', () => {
  it('sin ciclos ni therbligs no inventa valores', () => {
    const st = sessionStats(base);
    expect(st.nCycles).toBe(0);
    expect(st.meanCycleS).toBeNull();
    expect(st.cycleCvPct).toBeNull();
    expect(st.effPct).toBe(0);
    expect(st.durationMs).toBe(60_000);
  });

  it('calcula promedio, extremos y variabilidad del ciclo', () => {
    const cycles = [10, 12, 14].map((d, i) => ({ start: i * 20_000, end: i * 20_000 + d * 1000, duration: d }));
    const st = sessionStats(base, cycles);
    expect(st.meanCycleS).toBe(12);
    expect(st.minCycleS).toBe(10);
    expect(st.maxCycleS).toBe(14);
    expect(st.cycleCvPct).toBeCloseTo((2 / 12) * 100, 5); // desviación muestral = 2 s
  });
});
