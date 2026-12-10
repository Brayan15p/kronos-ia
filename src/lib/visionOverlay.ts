/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Cálculos puros para dibujar el análisis sobre el video: qué paso ocurre en el instante t,
// cuánto lleva, cuánto tiempo acumula cada paso y cuánto falta para terminar el análisis.

export interface OverlaySpan { start: number; end: number; label: string; es: string; confidence: number; needsReview: boolean }

/** Índice del tramo que contiene t (búsqueda binaria; los tramos vienen ordenados y sin solaparse). */
export function spanIndexAt(spans: OverlaySpan[], t: number): number {
  let lo = 0, hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = spans[mid];
    if (t < s.start) hi = mid - 1;
    else if (t >= s.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export interface StepTotal { label: string; es: string; seconds: number; count: number }

/** Tiempo acumulado por paso hasta el instante t (sin «NA»), en el orden en que aparece cada paso. */
export function stepTotalsUntil(spans: OverlaySpan[], t = Infinity): StepTotal[] {
  const map = new Map<string, StepTotal>();
  for (const s of spans) {
    if (s.label === "NA" || s.start >= t) continue;
    const secs = Math.min(s.end, t) - s.start;
    const cur = map.get(s.label) ?? { label: s.label, es: s.es, seconds: 0, count: 0 };
    cur.seconds += secs; cur.count += 1;
    map.set(s.label, cur);
  }
  return [...map.values()];
}

/** Cuántas operaciones (tramos con paso) empezaron antes de t, y cuántas hay en total. */
export function operationCounter(spans: OverlaySpan[], t: number): { done: number; total: number } {
  const ops = spans.filter((s) => s.label !== "NA");
  return { done: ops.filter((s) => s.start <= t).length, total: ops.length };
}

/** Segundos que faltan para terminar, a partir del ritmo medido. null si aún no hay ritmo. */
export function etaSeconds(done: number, total: number, msPerFrame: number): number | null {
  if (done <= 0 || !Number.isFinite(msPerFrame) || msPerFrame <= 0) return null;
  return Math.max(0, total - done) * msPerFrame / 1000;
}

/** "1:05" para la cuenta regresiva y los tiempos del panel. */
export function clock(s: number): string {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}
