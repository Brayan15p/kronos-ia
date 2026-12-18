/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Memoria de operaciones: reconocer pasos sin entrenar un modelo.
// El supervisor marca los pasos de 1–3 ciclos de referencia; cada instante del resto del video se
// asigna al paso cuyos ejemplos se parecen más (vecinos más cercanos por similitud coseno sobre los
// vectores de DINOv2). Si nada se parece lo suficiente, el instante queda "sin paso" y se marca
// para revisión: nunca se inventa un paso. Lógica pura y probada; no depende del navegador.

/** Un instante muestreado del video: tiempo en segundos y su vector (ya calculado). */
/** Lo que vio el detector en ese instante, normalizado 0–1: sirve para dibujar las capas sobre el video. */
export interface SamplePose {
  box: { x: number; y: number; w: number; h: number };
  points: { x: number; y: number }[][];
  /** Cuerpo completo (33 puntos de MediaPipe Pose) con visibilidad `v` 0–1, si se detectó a la persona. */
  body?: { x: number; y: number; v: number }[];
}

export interface Sample { t: number; vec: Float32Array; hands: boolean; pose?: SamplePose }

/** Tramo enseñado: el paso `step` (índice en la lista de pasos) ocurre entre start y end (s). */
export interface TaughtSpan { step: number; start: number; end: number }

export interface Memory {
  stepCount: number;
  protos: { step: number; vec: Float32Array }[];
  /** Similitud mínima para aceptar un paso; por debajo, "sin paso". Calibrada con los ejemplos. */
  threshold: number;
}

export interface Prediction { step: number; sim: number; margin: number }

export interface Segment {
  /** Índice del paso, o -1 si no se reconoció ninguno. */
  step: number;
  start: number;
  end: number;
  duration: number;
  /** Similitud media del tramo (0–1). */
  confidence: number;
  needsReview: boolean;
}

export interface StepStats { step: number; count: number; median: number; mean: number }

export const NO_STEP = -1;

export function l2normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

/** Producto punto; con vectores normalizados es la similitud coseno. */
export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Contexto temporal: promedia cada vector con sus vecinos (±radius) y normaliza.
 * Un paso dura más que un instante, así que el contexto reduce el parpadeo entre pasos.
 */
export function contextualize(vectors: Float32Array[], radius = 1): Float32Array[] {
  return vectors.map((_, i) => {
    const lo = Math.max(0, i - radius), hi = Math.min(vectors.length - 1, i + radius);
    const acc = new Float32Array(vectors[i].length);
    for (let j = lo; j <= hi; j++) for (let d = 0; d < acc.length; d++) acc[d] += vectors[j][d];
    return l2normalize(acc);
  });
}

function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Similitud por paso: media de los k ejemplos más parecidos de cada paso. */
function stepScores(memory: Memory, v: Float32Array, k: number, skip?: number): number[] {
  const per: number[][] = Array.from({ length: memory.stepCount }, () => []);
  memory.protos.forEach((p, i) => { if (i !== skip) per[p.step].push(dot(p.vec, v)); });
  return per.map((sims) => {
    if (!sims.length) return -Infinity;
    sims.sort((a, b) => b - a);
    const top = sims.slice(0, k);
    return top.reduce((a, b) => a + b, 0) / top.length;
  });
}

/**
 * Construye la memoria con los instantes que caen dentro de los tramos enseñados.
 * Los instantes pegados al borde de un tramo mezclan dos pasos (el contexto temporal promedia
 * vecinos), así que no se guardan como ejemplos salvo que el tramo sea muy corto.
 * El umbral sale de los propios ejemplos centrales (sin contarse a sí mismos): el percentil 10 de
 * lo que cada uno se parece a su paso, con un 5 % de holgura, y nunca por encima del punto medio
 * entre eso y lo que se parece al paso rival (percentil 90). Así lo ajeno (pausas, otra tarea)
 * queda debajo sin recortar las variaciones normales de cada paso.
 */
export function buildMemory(vectors: Float32Array[], times: number[], spans: TaughtSpan[], stepCount: number, k = 3): Memory {
  const protos: Memory["protos"] = [];
  const taught: { step: number; vec: Float32Array; proto: number }[] = [];
  spans.forEach((span) => {
    if (span.step < 0 || span.step >= stepCount) return;
    const idx = times.map((t, i) => (t >= span.start && t < span.end ? i : -1)).filter((i) => i >= 0);
    idx.forEach((i, j) => {
      const edge = idx.length >= 4 && (j === 0 || j === idx.length - 1);
      taught.push({ step: span.step, vec: vectors[i], proto: edge ? -1 : protos.length });
      if (!edge) protos.push({ step: span.step, vec: vectors[i] });
    });
  });
  const memory: Memory = { stepCount, protos, threshold: 0 };
  // Calibra solo con muestras centrales: los bordes mezclan dos pasos y bajarían el umbral.
  const core = taught.filter((q) => q.proto >= 0);
  const pool = core.length >= 2 ? core : taught;
  const own: number[] = [];
  const other: number[] = [];
  pool.forEach((q) => {
    const scores = stepScores(memory, q.vec, k, q.proto);
    if (Number.isFinite(scores[q.step])) own.push(scores[q.step]);
    const rival = Math.max(...scores.filter((_, s) => s !== q.step).filter(Number.isFinite));
    if (Number.isFinite(rival)) other.push(rival);
  });
  if (own.length < 2) {
    memory.threshold = 0.5;
  } else {
    // El umbral queda entre lo que se parece un paso a sí mismo y lo que se parece a otro paso.
    const low = quantile(own, 0.1);
    const high = other.length ? quantile(other, 0.9) : Number.NaN;
    const gap = Number.isFinite(high) && low > high;
    memory.threshold = Math.max(0, gap ? Math.min(low * 0.95, (low + high) / 2) : low * 0.95);
  }
  return memory;
}

/** Pasos enseñados que no tienen ningún ejemplo: hay que marcarlos de nuevo. */
export function missingSteps(memory: Memory): number[] {
  const seen = new Set(memory.protos.map((p) => p.step));
  return Array.from({ length: memory.stepCount }, (_, i) => i).filter((i) => !seen.has(i));
}

export function classify(memory: Memory, vectors: Float32Array[], k = 3): Prediction[] {
  return vectors.map((v) => {
    const scores = stepScores(memory, v, k);
    let best = NO_STEP, bestSim = -Infinity, second = -Infinity;
    scores.forEach((s, i) => {
      if (s > bestSim) { second = bestSim; bestSim = s; best = i; } else if (s > second) second = s;
    });
    const margin = Number.isFinite(second) ? bestSim - second : 1;
    const sim = Number.isFinite(bestSim) ? bestSim : 0;
    return { step: sim >= memory.threshold ? best : NO_STEP, sim, margin };
  });
}

/** Filtro de mayoría en una ventana impar: quita saltos de un solo instante. */
export function smoothLabels(labels: number[], window = 5): number[] {
  const half = Math.floor(window / 2);
  return labels.map((center, i) => {
    const counts = new Map<number, number>();
    for (let j = Math.max(0, i - half); j <= Math.min(labels.length - 1, i + half); j++) {
      counts.set(labels[j], (counts.get(labels[j]) ?? 0) + 1);
    }
    let best = center, bestCount = counts.get(center) ?? 0;
    counts.forEach((c, label) => { if (c > bestCount) { best = label; bestCount = c; } });
    return best;
  });
}

/**
 * Convierte etiquetas por instante en tramos. Los tramos más cortos que minDuration se absorben en
 * el anterior (o en el siguiente si es el primero). `dt` es el paso de muestreo en segundos.
 */
export function toSegments(times: number[], labels: number[], preds: Prediction[], threshold: number,
  dt: number, minDuration = 0.5): Segment[] {
  type Run = { step: number; i0: number; i1: number };
  const runs: Run[] = [];
  labels.forEach((step, i) => {
    const last = runs[runs.length - 1];
    if (last && last.step === step) last.i1 = i; else runs.push({ step, i0: i, i1: i });
  });
  const len = (r: Run) => times[r.i1] + dt - times[r.i0];
  for (let i = 0; i < runs.length && runs.length > 1;) {
    if (len(runs[i]) >= minDuration) { i++; continue; }
    if (i > 0) { runs[i - 1].i1 = runs[i].i1; runs.splice(i, 1); }
    else { runs[1].i0 = runs[0].i0; runs.splice(0, 1); }
    // Al absorber, dos tramos vecinos pueden quedar con el mismo paso: se unen.
    for (let j = 1; j < runs.length; j++) {
      if (runs[j].step === runs[j - 1].step) { runs[j - 1].i1 = runs[j].i1; runs.splice(j, 1); j--; }
    }
    i = 0;
  }
  return runs.map((r) => {
    const sims = preds.slice(r.i0, r.i1 + 1).map((p) => p.sim);
    const margins = preds.slice(r.i0, r.i1 + 1).map((p) => p.margin);
    const confidence = sims.reduce((a, b) => a + b, 0) / sims.length;
    const margin = margins.reduce((a, b) => a + b, 0) / margins.length;
    const start = times[r.i0], end = times[r.i1] + dt;
    return {
      step: r.step, start, end, duration: end - start,
      confidence: Math.max(0, Math.min(1, confidence)),
      needsReview: r.step === NO_STEP || confidence < threshold + 0.03 || margin < 0.01,
    };
  });
}

/** Ciclos completos: cada vuelta al primer paso desde otro paso abre un ciclo nuevo. */
export function countCycles(segments: Segment[]): number {
  const steps = segments.filter((s) => s.step !== NO_STEP).map((s) => s.step);
  let cycles = 0;
  steps.forEach((s, i) => { if (s === 0 && (i === 0 || steps[i - 1] !== 0)) cycles++; });
  return cycles;
}

export function stepStats(segments: Segment[], stepCount: number): StepStats[] {
  return Array.from({ length: stepCount }, (_, step) => {
    const d = segments.filter((s) => s.step === step).map((s) => s.duration);
    return {
      step, count: d.length,
      median: d.length ? quantile(d, 0.5) : 0,
      mean: d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0,
    };
  });
}

/** Todo el reconocimiento en una llamada: contexto → memoria → clasificación → suavizado → tramos. */
export function recognize(samples: Sample[], spans: TaughtSpan[], stepCount: number, dt: number) {
  const vectors = contextualize(samples.map((s) => l2normalize(s.vec)));
  const times = samples.map((s) => s.t);
  const memory = buildMemory(vectors, times, spans, stepCount);
  const preds = classify(memory, vectors);
  const labels = smoothLabels(preds.map((p) => p.step));
  const segments = toSegments(times, labels, preds, memory.threshold, dt);
  return { memory, segments, missing: missingSteps(memory) };
}

export function segmentsToCsv(segments: Segment[], stepNames: string[]): string {
  const name = (s: number) => (s === NO_STEP ? "Sin paso" : stepNames[s] ?? `Paso ${s + 1}`);
  const esc = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const rows = segments.map((s) => [name(s.step), s.start.toFixed(2), s.end.toFixed(2), s.duration.toFixed(2),
    (s.confidence * 100).toFixed(0), s.needsReview ? "sí" : "no"].map(String).map(esc).join(","));
  return ["paso,inicio_s,fin_s,duracion_s,confianza_pct,revisar", ...rows].join("\n");
}

export interface RecognizedCycle {
  start: number;
  end: number;
  duration: number;
  /** Duración total por paso dentro del ciclo (un paso puede aparecer en varios tramos). */
  steps: { step: number; duration: number }[];
  omitted: number[];
  needsReview: boolean;
}

/**
 * Agrupa los tramos en ciclos: cada ciclo empieza con el primer paso y termina con el último paso
 * reconocido antes del siguiente inicio. Las pausas "sin paso" entre ciclos no se cuentan.
 */
export function segmentsToCycles(segments: Segment[], stepCount: number): RecognizedCycle[] {
  const cycles: Segment[][] = [];
  segments.forEach((s, i) => {
    if (s.step === 0 && (i === 0 || segments[i - 1].step !== 0)) cycles.push([]);
    if (cycles.length) cycles[cycles.length - 1].push(s);
  });
  return cycles.map((segs) => {
    const known = segs.filter((s) => s.step !== NO_STEP);
    const last = known[known.length - 1];
    const inside = segs.filter((s) => s.end <= last.end);
    const per = new Map<number, number>();
    known.forEach((s) => per.set(s.step, (per.get(s.step) ?? 0) + s.duration));
    const start = segs[0].start, end = last.end;
    return {
      start, end, duration: end - start,
      steps: [...per.entries()].sort((a, b) => a[0] - b[0]).map(([step, duration]) => ({ step, duration })),
      omitted: Array.from({ length: stepCount }, (_, i) => i).filter((i) => !per.has(i)),
      needsReview: inside.some((s) => s.needsReview),
    };
  });
}
