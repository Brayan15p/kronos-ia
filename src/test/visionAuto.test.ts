/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { NO_STEP, type Sample, type Segment } from "@/lib/browserOps/operationMemory";
import { confirmAll, correctSegment, friendlyError, recognizeWithTeacher, reviewSummary, spansFromMarks } from "@/lib/visionAuto";

// Generador determinista: cada paso es un vector «centro» y cada instante, ese centro con ruido.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
const DIM = 32;
const center = (r: () => number) => Float32Array.from({ length: DIM }, () => r() * 2 - 1);
const near = (c: Float32Array, noise: number, r: () => number) => Float32Array.from(c, (x) => x + (r() * 2 - 1) * noise);

function video(centers: Float32Array[], pause: Float32Array, cycles: number, r: () => number, stepSec = 3, dt = 0.25) {
  const samples: Sample[] = [];
  const truth: number[] = [];
  let t = 0;
  const push = (c: Float32Array, label: number, sec: number) => {
    for (let k = 0; k < sec / dt; k++) { samples.push({ t, vec: near(c, 0.3, r), hands: true }); truth.push(label); t += dt; }
  };
  for (let c = 0; c < cycles; c++) {
    centers.forEach((cn, i) => push(cn, i, stepSec));
    if (c === 0) push(pause, NO_STEP, 4);
  }
  return { samples, truth };
}

describe("revisar automático entre videos", () => {
  const r = rng(11);
  const centers = [center(r), center(r), center(r)];
  const pause = center(r);
  const teacher = video(centers, pause, 1, r);
  const teaching = { stepNames: ["Tomar", "Ensamblar", "Apretar"], spans: spansFromMarks([0, 3, 6], 9) };

  it("enseñar un ciclo en un video reconoce los pasos de OTRO video", () => {
    const target = video(centers, pause, 3, r);
    const { segments, missing } = recognizeWithTeacher(teacher.samples, teaching, target.samples);
    expect(missing).toEqual([]);
    const at = (t: number) => segments.find((s) => t >= s.start && t < s.end)?.step;
    const hits = target.samples.filter((s, i) => at(s.t) === target.truth[i]).length;
    expect(hits / target.samples.length).toBeGreaterThan(0.9);
    // La pausa ajena queda «sin paso», no se inventa una operación.
    expect(segments.some((s) => s.step === NO_STEP && s.duration >= 3)).toBe(true);
  });

  it("si falta un paso por enseñar, lo informa", () => {
    const partial = { ...teaching, spans: spansFromMarks([0, 3], 6) };
    expect(recognizeWithTeacher(teacher.samples, partial, teacher.samples).missing).toEqual([2]);
  });

  it("un video vacío no rompe nada", () => {
    expect(recognizeWithTeacher(teacher.samples, teaching, []).segments).toEqual([]);
  });

  const seg = (step: number, start: number, end: number, needsReview = false): Segment =>
    ({ step, start, end, duration: end - start, confidence: 0.8, needsReview });

  it("resume cuánto hay que revisar", () => {
    const s = [seg(0, 0, 3), seg(NO_STEP, 3, 4, true), seg(1, 4, 10)];
    expect(reviewSummary(s)).toEqual({ share: 0.1, count: 1 });
    expect(reviewSummary([])).toEqual({ share: 0, count: 0 });
  });

  it("corregir un tramo lo confirma y lo une con su vecino igual", () => {
    const s = [seg(0, 0, 3), seg(NO_STEP, 3, 4, true), seg(1, 4, 10)];
    const fixed = correctSegment(s, 1, 0);
    expect(fixed).toHaveLength(2);
    expect(fixed[0]).toMatchObject({ step: 0, start: 0, end: 4, duration: 4, needsReview: false });
    expect(correctSegment(s, 9, 0)).toBe(s);
    expect(confirmAll(s).every((x) => !x.needsReview)).toBe(true);
  });

  it("las marcas se convierten en tramos consecutivos", () => {
    expect(spansFromMarks([1, 4], 9)).toEqual([{ step: 0, start: 1, end: 4 }, { step: 1, start: 4, end: 9 }]);
  });
});

describe("mensajes de error del análisis", () => {
  it("traduce fallos de red y de formato a lenguaje claro", () => {
    expect(friendlyError("no available backend found. ERR: [wasm] TypeError: Failed to fetch")).toMatch(/conexión/);
    expect(friendlyError("MEDIA_ERR_SRC_NOT_SUPPORTED")).toMatch(/MP4/);
    expect(friendlyError("")).toBe("error desconocido.");
  });
});
