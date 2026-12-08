/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect } from "vitest";
import { handsBox, centerBox } from "@/lib/browserOps/handCrop";
import {
  recognize, smoothLabels, toSegments, countCycles, stepStats, segmentsToCsv, buildMemory, l2normalize,
  segmentsToCycles, NO_STEP, type Sample, type Segment,
} from "@/lib/browserOps/operationMemory";

// Generador reproducible (sin Math.random) para que las pruebas den siempre lo mismo.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 - 0.5; };
}
const DIM = 64;
function vecNear(center: Float32Array, noise: number, r: () => number) {
  const v = new Float32Array(DIM);
  for (let i = 0; i < DIM; i++) v[i] = center[i] + noise * r();
  return v;
}
function randomCenter(r: () => number) {
  const v = new Float32Array(DIM);
  for (let i = 0; i < DIM; i++) v[i] = r();
  return l2normalize(v);
}

/** Video sintético: `cycles` ciclos de 3 pasos de `stepSec` s, con una pausa ajena tras el ciclo 2. */
function syntheticVideo(cycles: number, stepSec: number, pauseSec: number, noise = 0.15) {
  const r = rng(7);
  const centers = [randomCenter(r), randomCenter(r), randomCenter(r)];
  const pause = randomCenter(r);
  const dt = 0.5;
  const samples: Sample[] = [];
  const truth: number[] = [];
  let t = 0;
  const push = (center: Float32Array, label: number, sec: number) => {
    for (let k = 0; k < sec / dt; k++) {
      samples.push({ t, vec: vecNear(center, noise, r), hands: true });
      truth.push(label);
      t += dt;
    }
  };
  for (let c = 0; c < cycles; c++) {
    centers.forEach((center, step) => push(center, step, stepSec));
    if (c === 1) push(pause, NO_STEP, pauseSec);
  }
  return { samples, truth, dt };
}

describe("recorte de las manos", () => {
  it("encierra todas las manos en una caja cuadrada con margen, dentro del cuadro", () => {
    const box = handsBox([[{ x: 0.4, y: 0.5 }, { x: 0.5, y: 0.6 }], [{ x: 0.6, y: 0.55 }]], 640, 480)!;
    expect(box.size).toBeGreaterThan(0.2 * 640);
    expect(box.x).toBeLessThanOrEqual(0.4 * 640);
    expect(box.x + box.size).toBeGreaterThanOrEqual(0.6 * 640);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.size).toBeLessThanOrEqual(480);
  });

  it("se desplaza para no salirse del borde y respeta el lado mínimo", () => {
    const box = handsBox([[{ x: 0.99, y: 0.99 }]], 640, 480)!;
    expect(box.size).toBe(Math.round(0.2 * 480));
    expect(box.x + box.size).toBe(640);
    expect(box.y + box.size).toBe(480);
  });

  it("sin manos devuelve null y el cuadro completo se centra", () => {
    expect(handsBox([], 640, 480)).toBeNull();
    expect(centerBox(640, 480)).toEqual({ x: 80, y: 0, size: 480 });
  });
});

describe("memoria de operaciones", () => {
  it("con un solo ciclo enseñado reconoce los demás ciclos y deja la pausa sin paso", () => {
    const { samples, truth, dt } = syntheticVideo(4, 3, 4, 0.3);
    const spans = [0, 1, 2].map((step) => ({ step, start: step * 3, end: step * 3 + 3 }));
    const { segments, missing } = recognize(samples, spans, 3, dt);

    expect(missing).toEqual([]);
    expect(countCycles(segments)).toBe(4);
    // Exactitud por instante frente a la verdad.
    const labelAt = (t: number) => segments.find((s) => t >= s.start && t < s.end)?.step;
    const hits = samples.filter((s, i) => labelAt(s.t) === truth[i]).length;
    expect(hits / samples.length).toBeGreaterThan(0.9);
    // La pausa ajena no se convierte en un paso.
    expect(segments.some((s) => s.step === NO_STEP && s.duration >= 3)).toBe(true);
    // Duración por paso: 3 s ± 0,5 s.
    stepStats(segments, 3).forEach((st) => {
      expect(st.count).toBe(4);
      expect(Math.abs(st.median - 3)).toBeLessThanOrEqual(0.5);
    });
  });

  it("si falta un paso por enseñar lo informa en vez de inventarlo", () => {
    const { samples, dt } = syntheticVideo(2, 3, 0);
    const spans = [{ step: 0, start: 0, end: 3 }, { step: 1, start: 3, end: 6 }];
    expect(recognize(samples, spans, 3, dt).missing).toEqual([2]);
  });

  it("el umbral sale de los ejemplos y queda entre 0 y 1", () => {
    const { samples } = syntheticVideo(1, 3, 0);
    const m = buildMemory(samples.map((s) => l2normalize(s.vec)), samples.map((s) => s.t),
      [{ step: 0, start: 0, end: 9 }], 1);
    expect(m.threshold).toBeGreaterThan(0);
    expect(m.threshold).toBeLessThan(1);
  });
});

describe("suavizado y tramos", () => {
  it("el filtro de mayoría quita un salto aislado", () => {
    expect(smoothLabels([0, 0, 0, 1, 0, 0, 0])).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("los tramos cortos se absorben y los vecinos iguales se unen", () => {
    const times = [0, 0.5, 1, 1.5, 2, 2.5];
    const labels = [0, 0, 1, 0, 0, 0];
    const preds = labels.map(() => ({ step: 0, sim: 0.9, margin: 0.2 }));
    const segs = toSegments(times, labels, preds, 0.5, 0.5, 1);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ step: 0, start: 0, end: 3, needsReview: false });
  });

  it("el CSV usa los nombres de los pasos y marca lo que hay que revisar", () => {
    const segs: Segment[] = [
      { step: 0, start: 0, end: 2.5, duration: 2.5, confidence: 0.91, needsReview: false },
      { step: NO_STEP, start: 2.5, end: 4, duration: 1.5, confidence: 0.2, needsReview: true },
    ];
    expect(segmentsToCsv(segs, ["Tomar, pieza"])).toBe(
      'paso,inicio_s,fin_s,duracion_s,confianza_pct,revisar\n"Tomar, pieza",0.00,2.50,2.50,91,no\nSin paso,2.50,4.00,1.50,20,sí');
  });
});

describe("ciclos reconocidos", () => {
  it("agrupa por ciclo, no cuenta la pausa y detecta pasos omitidos", () => {
    const seg = (step: number, start: number, end: number, needsReview = false): Segment =>
      ({ step, start, end, duration: end - start, confidence: 0.9, needsReview });
    const cycles = segmentsToCycles([
      seg(0, 0, 2), seg(1, 2, 5), seg(2, 5, 6),
      seg(NO_STEP, 6, 10, true),
      seg(0, 10, 12), seg(2, 12, 13),
    ], 3);
    expect(cycles).toHaveLength(2);
    expect(cycles[0]).toMatchObject({ start: 0, end: 6, duration: 6, omitted: [], needsReview: false });
    expect(cycles[1]).toMatchObject({ start: 10, end: 13, omitted: [1] });
    expect(cycles[0].steps).toEqual([{ step: 0, duration: 2 }, { step: 1, duration: 3 }, { step: 2, duration: 1 }]);
  });
});

describe("bandera", () => {
  it("apagada por defecto; ?ops=1 la enciende y la recuerda; ?ops=0 la apaga", async () => {
    const { isBrowserOpsEnabled } = await import("@/lib/browserOps/flag");
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    expect(isBrowserOpsEnabled()).toBe(false);
    window.history.replaceState(null, "", "/?ops=1");
    expect(isBrowserOpsEnabled()).toBe(true);
    window.history.replaceState(null, "", "/");
    expect(isBrowserOpsEnabled()).toBe(true);
    window.history.replaceState(null, "", "/?ops=0");
    expect(isBrowserOpsEnabled()).toBe(false);
    window.history.replaceState(null, "", "/");
  });
});
