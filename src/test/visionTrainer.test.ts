/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { NO_STEP, type Sample, type Segment } from "@/lib/browserOps/operationMemory";
import {
  buildDataset, classWeights, datasetLoss, evaluate, initWeights, predictLabels, recognizeWithModel, rng, runs,
  segmentalF1, shouldPromote, splitVideos, train, trainEpoch, MODEL_KIND, type OwnModel, type TrainVideo,
} from "@/lib/visionTrainer";

const DIM = 24;
const r = rng(5);
const centers = [0, 1, 2, 3].map(() => Float32Array.from({ length: DIM }, () => r() * 2 - 1));

/** Video sintético: ciclos de 3 pasos de 3 s y una pausa; los tramos son la verdad. */
function video(id: string, cycles: number, noise: number, seed: number): TrainVideo {
  const g = rng(seed);
  const samples: Sample[] = [];
  const segments: Segment[] = [];
  let t = 0;
  const push = (k: number, sec: number) => {
    const start = t;
    for (let i = 0; i < sec * 4; i++) { samples.push({ t, vec: Float32Array.from(centers[k], (x) => x + (g() * 2 - 1) * noise), hands: true }); t += 0.25; }
    segments.push({ step: k === 3 ? NO_STEP : k, start, end: t, duration: t - start, confidence: 1, needsReview: false });
  };
  for (let c = 0; c < cycles; c++) { push(0, 3); push(1, 3); push(2, 3); if (c === 0) push(3, 2); }
  return { id, samples, segments };
}

describe("F1@50 por tramos", () => {
  it("vale 100 si la predicción es perfecta y 0 si no acierta nada", () => {
    const t = [0, 0, 1, 1, 2, 2];
    expect(segmentalF1(t, t, 9)).toBe(100);
    expect(segmentalF1([2, 2, 0, 0, 1, 1], t, 9)).toBe(0);
  });
  it("cuenta como fallo un tramo partido en dos (sobresegmentación)", () => {
    const truth = [0, 0, 0, 0, 1, 1, 1, 1];
    expect(segmentalF1([0, 0, 1, 0, 1, 1, 1, 1], truth, 9)).toBeLessThan(100);
  });
  it("ignora la clase «sin paso»", () => {
    // La mitad predicha como «sin paso» no penaliza; el tramo 0 solapa con IoU 0,5 → acierto.
    expect(segmentalF1([9, 9, 0, 0], [0, 0, 0, 0], 9)).toBe(100);
    expect(runs([1, 1, 2])).toEqual([{ c: 1, a: 0, b: 2 }, { c: 2, a: 2, b: 3 }]);
  });
});

describe("entrenamiento en el navegador", () => {
  it("solo usa cuadros anotados y la pausa es la última clase", () => {
    const v = video("a", 1, 0.1, 1);
    const ds = buildDataset([v], 3);
    expect(ds.classes).toBe(4);
    expect(ds.X.length).toBe(v.samples.length);
    expect(new Set(ds.y)).toEqual(new Set([0, 1, 2, 3]));
  });

  it("el gradiente analítico coincide con el numérico (la retropropagación es correcta)", () => {
    const ds = buildDataset([video("a", 1, 0.3, 2)], 3);
    const X = ds.X.slice(0, 6), y = ds.y.slice(0, 6);
    const cw = classWeights(y, ds.classes);
    const w = initWeights(ds.dim, 5, ds.classes, 3);
    // Un paso de SGD puro (Adam con t grande se comporta distinto): se compara la dirección de
    // descenso con diferencias finitas sobre la pérdida en un parámetro.
    // El primer paso de Adam mueve cada parámetro ≈ −lr·signo(gradiente): comparamos ese signo con
    // el de diferencias finitas en varios pesos de ambas capas.
    const loss0 = datasetLoss(w, X, y, cw);
    const eps = 1e-3;
    const probes: [Float32Array, number][] = [[w.W1, 3], [w.W1, 40], [w.W1, 77], [w.W2, 2], [w.W2, 11]];
    const numeric = probes.map(([P, q]) => {
      const o = P[q];
      P[q] = o + eps; const lp = datasetLoss(w, X, y, cw);
      P[q] = o - eps; const lm = datasetLoss(w, X, y, cw);
      P[q] = o;
      return (lp - lm) / (2 * eps);
    });
    const before = probes.map(([P, q]) => P[q]);
    const opt = { m: [w.W1, w.b1, w.W2, w.b2].map((p) => new Float32Array(p.length)), v: [w.W1, w.b1, w.W2, w.b2].map((p) => new Float32Array(p.length)), t: 0 };
    trainEpoch(w, X, y, cw, opt, 1e-3, rng(1), X.length, 0);
    let checked = 0;
    probes.forEach(([P, q], i) => {
      if (Math.abs(numeric[i]) < 1e-4) return;
      expect(Math.sign(P[q] - before[i])).toBe(-Math.sign(numeric[i]));
      checked++;
    });
    expect(checked).toBeGreaterThanOrEqual(3);
    expect(datasetLoss(w, X, y, cw)).toBeLessThan(loss0);
  });

  it("aprende los pasos y generaliza a un video que no vio", async () => {
    const vids = [video("a", 3, 0.6, 10), video("b", 3, 0.6, 11), video("c", 3, 0.6, 12)];
    const ds = buildDataset(vids, 3);
    const split = splitVideos(vids.length);
    expect(split).toEqual({ train: [0, 1], val: [2] });
    const logs: number[] = [];
    const { weights, history } = await train(ds, split, { epochs: 30, seed: 4 }, (e) => { logs.push(e.trainLoss); });
    expect(history.length).toBeGreaterThan(1);
    expect(logs[logs.length - 1]).toBeLessThan(logs[0]);
    const m = evaluate((vi) => predictLabels(weights, ds.X.filter((_, i) => ds.video[i] === vi)), ds, split.val);
    expect(m.accuracy).toBeGreaterThan(90);
    expect(m.f1_50).toBeGreaterThan(80);
  });

  it("es determinista con la misma semilla", async () => {
    const vids = [video("a", 2, 0.5, 20), video("b", 2, 0.5, 21)];
    const ds = buildDataset(vids, 3);
    const a = await train(ds, splitVideos(2), { epochs: 5, seed: 9 });
    const b = await train(ds, splitVideos(2), { epochs: 5, seed: 9 });
    expect(Array.from(a.weights.W2)).toEqual(Array.from(b.weights.W2));
  });

  it("sin cuadros de validación no entrena", async () => {
    const ds = buildDataset([video("a", 1, 0.1, 1)], 3);
    await expect(train(ds, { train: [0], val: [] })).rejects.toThrow(/validar/);
  });
});

describe("versiones del modelo", () => {
  const m = (f1_50: number, accuracy = 80) => ({ f1_50, accuracy, frames: 100 });
  it("la nueva solo se queda si mejora a la activa en los mismos videos", () => {
    expect(shouldPromote(m(70), m(65))).toBe(true);
    expect(shouldPromote(m(60), m(65))).toBe(false);
    expect(shouldPromote(m(65, 85), m(65, 80))).toBe(true);
    expect(shouldPromote(m(65, 80), m(65, 80))).toBe(false);
  });
  it("la primera versión debe igualar o superar a la referencia", () => {
    expect(shouldPromote(m(50), undefined, m(60))).toBe(false);
    expect(shouldPromote(m(60), undefined, m(60))).toBe(true);
    expect(shouldPromote(m(10))).toBe(true);
  });

  it("reconoce un video nuevo con el modelo propio", async () => {
    const vids = [video("a", 3, 0.4, 30), video("b", 3, 0.4, 31)];
    const ds = buildDataset(vids, 3);
    const { weights } = await train(ds, splitVideos(2), { epochs: 25, seed: 2 });
    const model: OwnModel = { kind: MODEL_KIND, version: 1, at: "", stepNames: ["A", "B", "C"], weights, trainVideos: ["a"], valVideos: ["b"], metrics: m(0), baseline: {}, bestEpoch: 1 };
    const segs = recognizeWithModel(model, video("z", 2, 0.4, 32).samples, 0.25);
    expect(segs.filter((s) => s.step !== NO_STEP).map((s) => s.step)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(segs.some((s) => s.step === NO_STEP)).toBe(true);
    expect(recognizeWithModel(model, [], 0.25)).toEqual([]);
  });
});
