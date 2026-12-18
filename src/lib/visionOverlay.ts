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

// ───────────── Capas: ciclos, alertas de verificación y pose interpolada ─────────────

export interface Cycle { index: number; start: number; end: number; steps: string[] }
export type AlertKind = "skip" | "order" | "review";
export interface OverlayAlert { t: number; kind: AlertKind; message: string; /** Pasos involucrados. */ labels: string[] }

/** Tramos con paso y duración suficiente: lo demás es ruido para ciclos y alertas. */
function steps(spans: OverlaySpan[], minDur: number): OverlaySpan[] {
  return spans.filter((s) => s.label !== "NA" && s.end - s.start >= minDur);
}

/**
 * Orden esperado de los pasos. Si se conoce (pasos enseñados), se usa ese; si no, el orden en que
 * aparece cada paso por primera vez en el video.
 */
export function expectedOrder(spans: OverlaySpan[], known?: string[], minDur = 0.5): string[] {
  if (known && known.length) return known;
  const seen: string[] = [];
  for (const s of steps(spans, minDur)) if (!seen.includes(s.label)) seen.push(s.label);
  return seen;
}

/**
 * Ciclos de trabajo: empieza uno nuevo cuando reaparece el primer paso del orden y el ciclo en curso
 * ya llegó al último paso. Así, repetir pasos dentro de un ciclo (tomar y enroscar cuatro patas) no
 * parte el ciclo. Si el último paso nunca aparece, todo el video cuenta como un solo ciclo.
 */
export function cyclesOf(spans: OverlaySpan[], order: string[], minDur = 0.5): Cycle[] {
  const st = steps(spans, minDur);
  if (!st.length) return [];
  const first = order[0], last = order.at(-1);
  const cycles: Cycle[] = [];
  let cur: Cycle | null = null;
  for (const s of st) {
    const opens = !cur || (s.label === first && cur.steps.includes(last));
    if (opens) {
      if (cur) cur.end = s.start;
      cur = { index: cycles.length + 1, start: s.start, end: s.end, steps: [] };
      cycles.push(cur);
    }
    if (cur!.steps.at(-1) !== s.label) cur!.steps.push(s.label);
    cur!.end = s.end;
  }
  return cycles;
}

/** Último ciclo que empezó antes de t (o null antes del primero). Si t > end, ese ciclo ya terminó. */
export function cycleAt(cycles: Cycle[], t: number): Cycle | null {
  let found: Cycle | null = null;
  for (const c of cycles) if (c.start <= t) found = c; else break;
  return found;
}

/**
 * Verificación: en cada ciclo, avisa si se saltó un paso (aparece uno posterior sin haber hecho el
 * anterior), si un paso se hizo fuera de orden y si el modelo no está seguro de un tramo.
 */
export function verifyAlerts(spans: OverlaySpan[], order: string[], esOf: (label: string) => string = (l) => l, minDur = 0.5): OverlayAlert[] {
  const alerts: OverlayAlert[] = [];
  const pos = new Map(order.map((l, i) => [l, i]));
  for (const c of cyclesOf(spans, order, minDur)) {
    const done = new Set<string>();
    let last = -1;
    for (const s of steps(spans, minDur)) {
      if (s.start < c.start || s.start >= c.end) continue;
      const i = pos.get(s.label);
      if (i === undefined) continue;
      if (i > last + 1) {
        const missed = order.slice(last + 1, i).filter((l) => !done.has(l));
        if (missed.length) alerts.push({ t: s.start, kind: "skip", message: `Ciclo ${c.index}: se saltó ${missed.map(esOf).join(", ")}`, labels: missed });
      } else if (i < last && !done.has(s.label)) {
        alerts.push({ t: s.start, kind: "order", message: `Ciclo ${c.index}: ${esOf(s.label)} fuera de orden`, labels: [s.label] });
      }
      done.add(s.label);
      last = Math.max(last, i);
    }
  }
  for (const s of steps(spans, minDur)) {
    if (s.needsReview) alerts.push({ t: s.start, kind: "review", message: `${s.es}: el modelo no está seguro (${Math.round(s.confidence * 100)} %)`, labels: [s.label] });
  }
  return alerts.sort((a, b) => a.t - b.t);
}

export interface PoseLike { box: { x: number; y: number; w: number; h: number }; points: { x: number; y: number }[][]; body?: { x: number; y: number; v: number }[] }

/**
 * Pose en el instante t, interpolada entre las dos muestras vecinas para que el esqueleto se mueva
 * suave aunque el análisis tome 2–4 cuadros por segundo. Si las manos cambian entre muestras, usa la más cercana.
 */
export function poseAt(samples: { t: number; pose?: PoseLike }[], t: number, maxGap = 1.5): PoseLike | null {
  if (!samples.length) return null;
  let lo = 0, hi = samples.length - 1;
  if (t <= samples[0].t) return samples[0].pose ?? null;
  if (t >= samples[hi].t) return t - samples[hi].t <= maxGap ? samples[hi].pose ?? null : null;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid].t <= t) lo = mid; else hi = mid; }
  const a = samples[lo], b = samples[hi];
  if (!a.pose || !b.pose) return (t - a.t < b.t - t ? a.pose : b.pose) ?? null;
  if (b.t - a.t > maxGap) return t - a.t < b.t - t ? a.pose : b.pose;
  const k = (t - a.t) / (b.t - a.t);
  const mix = (x: number, y: number) => x + (y - x) * k;
  const box = { x: mix(a.pose.box.x, b.pose.box.x), y: mix(a.pose.box.y, b.pose.box.y), w: mix(a.pose.box.w, b.pose.box.w), h: mix(a.pose.box.h, b.pose.box.h) };
  const same = a.pose.points.length === b.pose.points.length && a.pose.points.every((p, i) => p.length === b.pose!.points[i].length);
  const points = same
    ? a.pose.points.map((hand, i) => hand.map((p, j) => ({ x: mix(p.x, b.pose!.points[i][j].x), y: mix(p.y, b.pose!.points[i][j].y) })))
    : (k < 0.5 ? a.pose.points : b.pose.points);
  const ab = a.pose.body, bb = b.pose.body;
  const body = ab && bb && ab.length === bb.length
    ? ab.map((p, j) => ({ x: mix(p.x, bb[j].x), y: mix(p.y, bb[j].y), v: Math.min(p.v, bb[j].v) }))
    : (k < 0.5 ? ab : bb);
  return body ? { box, points, body } : { box, points };
}
