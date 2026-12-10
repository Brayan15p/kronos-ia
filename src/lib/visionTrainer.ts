/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// «Entrenar aquí»: una cabeza pequeña (perceptrón de una capa oculta) que aprende las operaciones a
// partir de los vectores DINOv2 que el laboratorio ya calculó. Entrena en el navegador en segundos,
// sin GPU ni cuentas externas. Rigor:
//  - Solo se entrena con tramos CONFIRMADOS por una persona (nada dudoso entra al entrenamiento).
//  - La validación es por VIDEO: el modelo se mide en videos que no vio al entrenar.
//  - Se mide con exactitud por cuadro y F1@50 por tramos (la métrica principal del proyecto).
//  - Una versión nueva solo reemplaza a la activa si es mejor en los MISMOS videos de validación.
// Lógica pura y determinista (semilla fija): se prueba en Node sin navegador.
import { contextualize, l2normalize, NO_STEP, smoothLabels, type Sample, type Segment } from "@/lib/browserOps/operationMemory";

export const MODEL_KIND = "kronos-cabeza-mlp/1";

/** Un video listo para entrenar: sus vectores y los tramos confirmados. */
export type TrainVideo = { id: string; samples: Sample[]; segments: Segment[] };

export type Dataset = { X: Float32Array[]; y: number[]; video: number[]; classes: number; dim: number };

/** Etiqueta por cuadro: el paso del tramo que lo contiene; «sin paso» es la última clase. */
export function buildDataset(videos: TrainVideo[], stepCount: number): Dataset {
  const X: Float32Array[] = [];
  const y: number[] = [];
  const video: number[] = [];
  videos.forEach((v, vi) => {
    const vecs = contextualize(v.samples.map((s) => l2normalize(s.vec)));
    v.samples.forEach((s, i) => {
      const seg = v.segments.find((g) => s.t >= g.start && s.t < g.end);
      if (!seg) return; // fuera de lo anotado: no se usa
      X.push(vecs[i]);
      y.push(seg.step === NO_STEP ? stepCount : seg.step);
      video.push(vi);
    });
  });
  return { X, y, video, classes: stepCount + 1, dim: X[0]?.length ?? 0 };
}

/** Generador pseudoaleatorio determinista (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pesos del modelo: dim → hidden (ReLU) → classes (softmax). */
export type Weights = { dim: number; hidden: number; classes: number; W1: Float32Array; b1: Float32Array; W2: Float32Array; b2: Float32Array };

export function initWeights(dim: number, hidden: number, classes: number, seed = 1): Weights {
  const r = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const he = (fanIn: number, n: number) => Float32Array.from({ length: n }, () => gauss() * Math.sqrt(2 / fanIn));
  return { dim, hidden, classes, W1: he(dim, dim * hidden), b1: new Float32Array(hidden), W2: he(hidden, hidden * classes), b2: new Float32Array(classes) };
}

const cloneW = (w: Weights): Weights => ({ ...w, W1: w.W1.slice(), b1: w.b1.slice(), W2: w.W2.slice(), b2: w.b2.slice() });

/** Probabilidades por clase de un vector. */
export function predictProba(w: Weights, x: Float32Array): Float32Array {
  const h = new Float32Array(w.hidden);
  for (let j = 0; j < w.hidden; j++) {
    let s = w.b1[j];
    for (let i = 0; i < w.dim; i++) s += x[i] * w.W1[i * w.hidden + j];
    h[j] = s > 0 ? s : 0;
  }
  const z = new Float32Array(w.classes);
  let max = -Infinity;
  for (let k = 0; k < w.classes; k++) {
    let s = w.b2[k];
    for (let j = 0; j < w.hidden; j++) s += h[j] * w.W2[j * w.classes + k];
    z[k] = s; if (s > max) max = s;
  }
  let sum = 0;
  for (let k = 0; k < w.classes; k++) { z[k] = Math.exp(z[k] - max); sum += z[k]; }
  for (let k = 0; k < w.classes; k++) z[k] /= sum;
  return z;
}

/** Pesos por clase inversos a su frecuencia: las pausas o pasos cortos no se ignoran. */
export function classWeights(y: number[], classes: number): Float32Array {
  const n = new Float32Array(classes);
  y.forEach((c) => n[c]++);
  const present = Array.from(n).filter((c) => c > 0).length || 1;
  return Float32Array.from(n, (c) => (c > 0 ? y.length / (present * c) : 0));
}

type Adam = { m: Float32Array[]; v: Float32Array[]; t: number };

/** Una época de Adam con minilotes barajados. Devuelve la pérdida media (entropía cruzada ponderada). */
export function trainEpoch(w: Weights, X: Float32Array[], y: number[], cw: Float32Array, opt: Adam, lr: number, r: () => number, batch = 32, l2 = 1e-4): number {
  const idx = X.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const params = [w.W1, w.b1, w.W2, w.b2];
  let total = 0, wsum = 0;
  for (let s = 0; s < idx.length; s += batch) {
    const grads = params.map((p) => new Float32Array(p.length));
    const [gW1, gb1, gW2, gb2] = grads;
    let bw = 0;
    for (const n of idx.slice(s, s + batch)) {
      const x = X[n], c = y[n], weight = cw[c];
      const pre = new Float32Array(w.hidden), h = new Float32Array(w.hidden);
      for (let j = 0; j < w.hidden; j++) {
        let v = w.b1[j];
        for (let i = 0; i < w.dim; i++) v += x[i] * w.W1[i * w.hidden + j];
        pre[j] = v; h[j] = v > 0 ? v : 0;
      }
      const p = new Float32Array(w.classes);
      let max = -Infinity;
      for (let k = 0; k < w.classes; k++) { let v = w.b2[k]; for (let j = 0; j < w.hidden; j++) v += h[j] * w.W2[j * w.classes + k]; p[k] = v; if (v > max) max = v; }
      let sum = 0;
      for (let k = 0; k < w.classes; k++) { p[k] = Math.exp(p[k] - max); sum += p[k]; }
      for (let k = 0; k < w.classes; k++) p[k] /= sum;
      total += -Math.log(Math.max(p[c], 1e-12)) * weight; wsum += weight; bw += weight;
      // Retropropagación: dL/dz = (p − onehot) · peso de la clase.
      const dz = p.map((v, k) => (v - (k === c ? 1 : 0)) * weight);
      const dh = new Float32Array(w.hidden);
      for (let j = 0; j < w.hidden; j++) {
        let acc = 0;
        for (let k = 0; k < w.classes; k++) { gW2[j * w.classes + k] += h[j] * dz[k]; acc += w.W2[j * w.classes + k] * dz[k]; }
        dh[j] = pre[j] > 0 ? acc : 0;
      }
      for (let k = 0; k < w.classes; k++) gb2[k] += dz[k];
      for (let j = 0; j < w.hidden; j++) {
        if (!dh[j]) continue;
        gb1[j] += dh[j];
        for (let i = 0; i < w.dim; i++) gW1[i * w.hidden + j] += x[i] * dh[j];
      }
    }
    opt.t++;
    const b1c = 1 - 0.9 ** opt.t, b2c = 1 - 0.999 ** opt.t;
    params.forEach((P, pi) => {
      const g = grads[pi], m = opt.m[pi], v = opt.v[pi];
      const decay = pi === 0 || pi === 2 ? l2 : 0;
      for (let q = 0; q < P.length; q++) {
        const gq = g[q] / Math.max(bw, 1e-9) + decay * P[q];
        m[q] = 0.9 * m[q] + 0.1 * gq;
        v[q] = 0.999 * v[q] + 0.001 * gq * gq;
        P[q] -= (lr * (m[q] / b1c)) / (Math.sqrt(v[q] / b2c) + 1e-8);
      }
    });
  }
  return wsum ? total / wsum : 0;
}

export function datasetLoss(w: Weights, X: Float32Array[], y: number[], cw: Float32Array): number {
  let t = 0, s = 0;
  X.forEach((x, i) => { const p = predictProba(w, x); t += -Math.log(Math.max(p[y[i]], 1e-12)) * cw[y[i]]; s += cw[y[i]]; });
  return s ? t / s : 0;
}

/** Tramos (clase, inicio, fin) de una secuencia de etiquetas por cuadro. */
export function runs(labels: number[]): { c: number; a: number; b: number }[] {
  const out: { c: number; a: number; b: number }[] = [];
  labels.forEach((c, i) => { const last = out[out.length - 1]; if (last && last.c === c) last.b = i + 1; else out.push({ c, a: i, b: i + 1 }); });
  return out;
}

/**
 * F1@τ por tramos (Lea et al., 2017; MS-TCN): un tramo predicho acierta si solapa (IoU ≥ τ) con un
 * tramo real de la misma clase aún no emparejado. La clase «sin paso» se excluye. Resultado 0–100.
 */
export function segmentalF1(pred: number[], truth: number[], ignore: number, tau = 0.5): number {
  const P = runs(pred).filter((r) => r.c !== ignore);
  const T = runs(truth).filter((r) => r.c !== ignore);
  const used = new Array(T.length).fill(false);
  let tp = 0;
  for (const p of P) {
    let best = -1, bestIoU = 0;
    T.forEach((t, j) => {
      if (used[j] || t.c !== p.c) return;
      const inter = Math.max(0, Math.min(p.b, t.b) - Math.max(p.a, t.a));
      const iou = inter / (Math.max(p.b, t.b) - Math.min(p.a, t.a));
      if (iou > bestIoU) { bestIoU = iou; best = j; }
    });
    if (best >= 0 && bestIoU >= tau) { tp++; used[best] = true; }
  }
  const fp = P.length - tp, fn = T.length - tp;
  const prec = tp + fp ? tp / (tp + fp) : 0, rec = tp + fn ? tp / (tp + fn) : 0;
  return prec + rec ? (200 * prec * rec) / (prec + rec) : 0;
}

export type Metrics = { accuracy: number; f1_50: number; frames: number };

/** Mide un predictor por cuadro en un conjunto de videos (cada video por separado, F1 promediado). */
export function evaluate(predict: (vi: number) => number[], ds: Dataset, videos: number[]): Metrics {
  let hit = 0, n = 0;
  const f1s: number[] = [];
  videos.forEach((vi) => {
    const truth = ds.y.filter((_, i) => ds.video[i] === vi);
    if (!truth.length) return;
    const pred = predict(vi);
    pred.forEach((p, i) => { if (p === truth[i]) hit++; });
    n += truth.length;
    f1s.push(segmentalF1(pred, truth, ds.classes - 1));
  });
  return { accuracy: n ? (100 * hit) / n : 0, f1_50: f1s.length ? f1s.reduce((a, b) => a + b, 0) / f1s.length : 0, frames: n };
}

/** Predicción suavizada (filtro de mayoría, como el reconocimiento por referencia). */
export function predictLabels(w: Weights, X: Float32Array[]): number[] {
  return smoothLabels(X.map((x) => { const p = predictProba(w, x); let b = 0; p.forEach((v, k) => { if (v > p[b]) b = k; }); return b; }));
}

/** Videos de validación: el último tercio (al menos 1); el resto entrena. Determinista. */
export function splitVideos(count: number): { train: number[]; val: number[] } {
  const nVal = Math.max(1, Math.round(count / 3));
  const all = Array.from({ length: count }, (_, i) => i);
  return { train: all.slice(0, count - nVal), val: all.slice(count - nVal) };
}

export type EpochLog = { epoch: number; trainLoss: number; valLoss: number; valAccuracy: number };
export type TrainOptions = { hidden?: number; epochs?: number; lr?: number; patience?: number; seed?: number };

/** Entrena con parada temprana sobre la pérdida de validación y se queda con los mejores pesos. */
export async function train(ds: Dataset, split: { train: number[]; val: number[] }, opts: TrainOptions = {}, onEpoch?: (e: EpochLog) => void | Promise<void>) {
  const { hidden = 64, epochs = 60, lr = 0.003, patience = 8, seed = 1 } = opts;
  const pick = (set: number[]) => {
    const s = new Set(set);
    const idx = ds.y.map((_, i) => i).filter((i) => s.has(ds.video[i]));
    return { X: idx.map((i) => ds.X[i]), y: idx.map((i) => ds.y[i]) };
  };
  const tr = pick(split.train), va = pick(split.val);
  if (!tr.X.length || !va.X.length) throw new Error("Hacen falta cuadros confirmados para entrenar y para validar.");
  const cw = classWeights(tr.y, ds.classes);
  const w = initWeights(ds.dim, hidden, ds.classes, seed);
  const opt: Adam = { m: [w.W1, w.b1, w.W2, w.b2].map((p) => new Float32Array(p.length)), v: [w.W1, w.b1, w.W2, w.b2].map((p) => new Float32Array(p.length)), t: 0 };
  const r = rng(seed + 1);
  let best = cloneW(w), bestLoss = Infinity, bestEpoch = 0, wait = 0;
  const history: EpochLog[] = [];
  for (let e = 1; e <= epochs; e++) {
    const trainLoss = trainEpoch(w, tr.X, tr.y, cw, opt, lr, r);
    const valLoss = datasetLoss(w, va.X, va.y, cw);
    const valAccuracy = (100 * va.X.filter((x, i) => { const p = predictProba(w, x); let b = 0; p.forEach((v, k) => { if (v > p[b]) b = k; }); return b === va.y[i]; }).length) / va.X.length;
    const log = { epoch: e, trainLoss, valLoss, valAccuracy };
    history.push(log);
    await onEpoch?.(log);
    if (valLoss < bestLoss - 1e-4) { bestLoss = valLoss; best = cloneW(w); bestEpoch = e; wait = 0; } else if (++wait >= patience) break;
  }
  return { weights: best, history, bestEpoch };
}

// ── Versiones del modelo propio ──
export type OwnModel = {
  kind: typeof MODEL_KIND;
  version: number;
  at: string;
  stepNames: string[];
  weights: Weights;
  /** Videos (ids) usados para entrenar y para validar. */
  trainVideos: string[];
  valVideos: string[];
  metrics: Metrics;
  /** Medido en los mismos videos de validación: referencia (sin entrenar) y versión anterior. */
  baseline: { reference?: Metrics; previous?: Metrics };
  bestEpoch: number;
};

/**
 * ¿Se queda la versión nueva? Solo si mejora el F1@50 de la activa en los mismos videos de
 * validación (empate: decide la exactitud). Sin versión activa, basta con superar a la referencia.
 */
export function shouldPromote(candidate: Metrics, previous?: Metrics, reference?: Metrics): boolean {
  const beats = (a: Metrics, b: Metrics) => a.f1_50 > b.f1_50 + 1e-9 || (Math.abs(a.f1_50 - b.f1_50) <= 1e-9 && a.accuracy > b.accuracy);
  if (previous) return beats(candidate, previous);
  return reference ? beats(candidate, reference) || candidate.f1_50 >= reference.f1_50 : true;
}

/** Reconoce un video con el modelo propio: tramos, con duda si la probabilidad media es baja. */
export function recognizeWithModel(model: OwnModel, samples: Sample[], dt: number): Segment[] {
  if (!samples.length) return [];
  const X = contextualize(samples.map((s) => l2normalize(s.vec)));
  const probs = X.map((x) => predictProba(model.weights, x));
  const none = model.weights.classes - 1;
  const labels = smoothLabels(probs.map((p) => { let b = 0; p.forEach((v, k) => { if (v > p[b]) b = k; }); return b; }));
  return runs(labels).map(({ c, a, b }) => {
    const conf = probs.slice(a, b).reduce((acc, p) => acc + p[c], 0) / (b - a);
    const start = samples[a].t, end = samples[b - 1].t + dt;
    return { step: c === none ? NO_STEP : c, start, end, duration: end - start, confidence: conf, needsReview: c === none || conf < 0.6 };
  });
}

/** Índices de los cuadros que caen en algún tramo anotado (los mismos que usa buildDataset). */
export const annotatedIndex = (v: TrainVideo) => v.samples.map((s, i) => (v.segments.some((g) => s.t >= g.start && s.t < g.end) ? i : -1)).filter((i) => i >= 0);

/** Etiquetas por cuadro (clases del dataset) a partir de unos tramos cualesquiera, p. ej. los de la referencia. */
export function labelsFromSegments(samples: Sample[], idx: number[], segments: Segment[], stepCount: number): number[] {
  return idx.map((i) => {
    const seg = segments.find((g) => samples[i].t >= g.start && samples[i].t < g.end);
    return !seg || seg.step === NO_STEP ? stepCount : seg.step;
  });
}
