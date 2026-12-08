/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Inferencia de un modelo entrenado en el navegador. Reproduce las características del
// entrenamiento (ai/kronos_ai/features/extract.py `windows` y features/hands.py): ventanas de 2 s
// cada 0,5 s con 16 cuadros, y por ventana [media de los vectores, último − primero]. Luego la cabeza
// temporal (ONNX) da la probabilidad de cada acción en cada instante.
import type { ModelFeatures, TrainedModel } from "./visionModels";

/** Primer índice i con a[i] >= x (numpy.searchsorted, lado izquierdo). */
function searchsorted(a: number[], x: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Igual que `windows()` en Python: centros desde 0 cada `stride` y los índices de sus cuadros. */
export function windowIndices(times: number[], windowS: number, strideS: number, numFrames: number) {
  const dur = times[times.length - 1];
  const centers: number[] = [];
  for (let c = 0; c <= dur + 1e-6; c += strideS) centers.push(Math.round(c * 1e6) / 1e6);
  const offs = Array.from({ length: numFrames }, (_, k) => -windowS / 2 + (k * windowS) / numFrames + windowS / numFrames / 2);
  const idx = centers.map((c) => offs.map((o) => Math.min(searchsorted(times, Math.min(Math.max(c + o, 0), dur)), times.length - 1)));
  return { centers, idx };
}

/** Matriz (D × T) en orden de canales, lista para la cabeza: D = 2 × 384 con «mean+delta». */
export function windowFeatures(vecs: Float32Array[], idx: number[][], pool: ModelFeatures["pool"]): { data: Float32Array; dim: number } {
  const d = vecs[0].length;
  const dim = pool === "mean+delta" ? 2 * d : d;
  const T = idx.length;
  const data = new Float32Array(dim * T);
  idx.forEach((ids, t) => {
    for (let j = 0; j < d; j++) {
      let s = 0;
      for (const i of ids) s += vecs[i][j];
      data[j * T + t] = s / ids.length;
      if (pool === "mean+delta") data[(d + j) * T + t] = vecs[ids[ids.length - 1]][j] - vecs[ids[0]][j];
    }
  });
  return { data, dim };
}

export type ActionSegment = { start: number; end: number; cls: number; confidence: number; needsReview: boolean };

/** Tramos de acción a partir de las probabilidades (C × T), igual que `segments_from_probs` en Python. */
export function probsToSegments(probs: Float32Array, C: number, centers: number[], strideS: number, duration: number, tau: number): ActionSegment[] {
  const T = centers.length;
  const lab = Array.from({ length: T }, (_, t) => {
    let best = 0;
    for (let c = 1; c < C; c++) if (probs[c * T + t] > probs[best * T + t]) best = c;
    return best;
  });
  const segs: ActionSegment[] = [];
  let s = 0;
  for (let i = 1; i <= T; i++) {
    if (i === T || lab[i] !== lab[s]) {
      let conf = 0;
      for (let t = s; t < i; t++) conf += probs[lab[s] * T + t];
      conf /= i - s;
      segs.push({
        start: Math.max(0, centers[s] - strideS / 2), end: Math.min(duration, centers[i - 1] + strideS / 2),
        cls: lab[s], confidence: conf, needsReview: conf < tau,
      });
      s = i;
    }
  }
  return segs;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ONNX Runtime Web se carga de la CDN solo al usarlo (como MediaPipe): así el despliegue no carga con
// su WASM de ~27 MB. La versión es la misma que trae transformers.js (package.json, onnxruntime-web).
const ORT_VERSION = "1.31.0-dev.20260914-8d85527a0";
const ORT_CDN = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
let ortPromise: Promise<typeof import("onnxruntime-web")> | null = null;

function loadOrt() {
  ortPromise ??= (import(/* @vite-ignore */ `${ORT_CDN}ort.wasm.min.mjs`) as Promise<typeof import("onnxruntime-web")>)
    .then((ort) => { ort.env.wasm.wasmPaths = ORT_CDN; return ort; })
    .catch((e) => { ortPromise = null; throw new Error(`No se pudo cargar ONNX Runtime (¿sin internet?): ${(e as Error).message}`); });
  return ortPromise;
}

/** Corre la cabeza del modelo sobre los vectores por cuadro (en el dispositivo, con ONNX Runtime Web). */
export async function runTrainedModel(model: TrainedModel, times: number[], vecs: Float32Array[], duration: number): Promise<ActionSegment[]> {
  const f = model.features;
  const { centers, idx } = windowIndices(times, f.window_s, f.stride_s, f.num_frames);
  const { data, dim } = windowFeatures(vecs, idx, f.pool);
  const ort = await loadOrt();
  ort.env.wasm.numThreads = 1; // sin aislamiento entre orígenes no hay hilos; la cabeza es pequeña
  const session = await ort.InferenceSession.create(b64ToBytes(model.onnx_base64), { executionProviders: ["wasm"] });
  try {
    const out = await session.run({ features: new ort.Tensor("float32", data, [1, dim, centers.length]) });
    const probs = out.probs.data as Float32Array;
    return probsToSegments(probs, model.classes.length, centers, f.stride_s, duration, model.abstention_threshold);
  } finally {
    await session.release();
  }
}

export type LabeledSpan = { start: number; end: number; label: string };

/** Etiqueta vigente en el instante t (o null si ningún tramo lo cubre). */
function labelAt(spans: LabeledSpan[], t: number): string | null {
  for (const s of spans) if (t >= s.start && t < s.end) return s.label;
  return null;
}

/** Qué fracción del video tiene la misma acción en la predicción y en la anotación (cada 0,1 s). */
export function agreement(pred: LabeledSpan[], truth: LabeledSpan[], duration: number): number {
  let ok = 0, n = 0;
  for (let t = 0.05; t < duration; t += 0.1) {
    const g = labelAt(truth, t);
    if (g === null) continue;
    n++;
    if (labelAt(pred, t) === g) ok++;
  }
  return n ? ok / n : 0;
}
