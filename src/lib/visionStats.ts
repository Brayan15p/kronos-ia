/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Indicadores de una sesión de Vision AI (operaciones de ensamble): ciclos, variabilidad y eficiencia.
import type { VisionSession } from '@/components/VisionAI/types';
import { THERBLIG_INFO } from '@/components/VisionAI/utils';
import type { DetectedCycle } from '@/lib/cycleDetector';

/** Indicadores de la sesión.  */
export function sessionStats(session: VisionSession, cycles: DetectedCycle[] = []) {
  const durationMs = (session.endTime || Date.now()) - session.startTime;
  const totalTherbligMs = session.therbligs.reduce((s, e) => s + e.duration, 0);
  const effMs = session.therbligs.filter(e => THERBLIG_INFO[e.type]?.efficient).reduce((s, e) => s + e.duration, 0);
  const effPct = totalTherbligMs ? Math.round((effMs / totalTherbligMs) * 100) : 0;
  const durs = cycles.map(c => c.duration);
  const mean = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null;
  const sd = durs.length > 1 && mean != null
    ? Math.sqrt(durs.reduce((a, b) => a + (b - mean) ** 2, 0) / (durs.length - 1)) : null;
  return {
    durationMs, totalTherbligMs, effPct,
    nCycles: durs.length,
    meanCycleS: mean,
    // Coeficiente de variación: qué tan repetible es el ciclo (≤ 10 % suele considerarse estable).
    cycleCvPct: sd != null && mean ? (sd / mean) * 100 : null,
    minCycleS: durs.length ? Math.min(...durs) : null,
    maxCycleS: durs.length ? Math.max(...durs) : null,
  };
}
