/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect } from "vitest";
import { probsToSegments, windowFeatures, windowIndices } from "@/lib/visionInference";
import { MODEL_SCHEMA, REFERENCE_MODEL, modelsFor, parseModel, type TrainedModel } from "@/lib/visionModels";

describe("inferencia en el navegador = entrenamiento", () => {
  it("las ventanas coinciden con windows() de Python (ai/tests/test_export_web.py)", () => {
    const times = Array.from({ length: 41 }, (_, i) => i / 8); // 0 … 5 s a 8 cuadros por segundo
    const { centers, idx } = windowIndices(times, 2, 0.5, 16);
    expect(centers.slice(0, 3)).toEqual([0, 0.5, 1]);
    expect(centers).toHaveLength(11);
    expect(idx[0]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(idx[4]).toEqual(Array.from({ length: 16 }, (_, k) => 9 + k));
  });

  it("cada ventana es [media, último − primero] en orden de canales", () => {
    const vecs = [new Float32Array([0, 10]), new Float32Array([2, 20]), new Float32Array([4, 30])];
    const { data, dim } = windowFeatures(vecs, [[0, 1, 2], [1, 2, 2]], "mean+delta");
    expect(dim).toBe(4);
    // canal 0: medias de las 2 ventanas; canal 2: deltas del canal 0
    [2, 10 / 3, 20, 80 / 3, 4, 2, 20, 10].forEach((x, i) => expect(data[i]).toBeCloseTo(x, 5));
  });

  it("une instantes con la misma acción y marca los dudosos", () => {
    // C = 2, T = 4: acción 1, 1, 0, 0
    const probs = new Float32Array([0.1, 0.2, 0.9, 0.55, 0.9, 0.8, 0.1, 0.45]);
    const segs = probsToSegments(probs, 2, [0, 0.5, 1, 1.5], 0.5, 1.7, 0.6);
    expect(segs.map((s) => [s.cls, s.start, s.end])).toEqual([[1, 0, 0.75], [0, 0.75, 1.7]]);
    expect(segs[1].needsReview).toBe(false);
    expect(segs[1].confidence).toBeCloseTo(0.725);
  });
});

describe("catálogo de modelos", () => {
  const base = {
    schema: MODEL_SCHEMA, id: "hands_dino_mstcn_mt", nombre: "Mesa", version: "v0", furniture: ["Lack_Side_Table"],
    encoder: "hands_dino", head: "mstcn", multitask: true, classes: [{ id: "NA", es: "Sin acción" }],
    features: { backbone: "Xenova/dinov2-small" }, abstention_threshold: 0.5, test_metrics: { "f1@50": 58.2 },
    provenance: "", license: "", onnx_base64: "AA==",
  };

  it("acepta un modelo exportado y rechaza otros archivos", () => {
    expect(parseModel(JSON.stringify(base)).id).toBe("hands_dino_mstcn_mt");
    expect(() => parseModel("{x")).toThrow(/JSON/);
    expect(() => parseModel(JSON.stringify({ ...base, schema: "otro" }))).toThrow(/Kronos/);
    expect(() => parseModel(JSON.stringify({ ...base, onnx_base64: "" }))).toThrow(/incompleto/);
    expect(() => parseModel(JSON.stringify({ ...base, features: { backbone: "videomae" } }))).toThrow(/navegador/);
  });

  it("ofrece los modelos del mueble elegido y siempre el modo por referencia", () => {
    const m = base as unknown as TrainedModel;
    expect(modelsFor("Lack_Side_Table", [m]).map((o) => o.id)).toEqual(["hands_dino_mstcn_mt", "referencia"]);
    expect(modelsFor("silla", [m])).toEqual([REFERENCE_MODEL]);
  });
});

describe("comparación con la anotación del video de prueba", () => {
  it("mide la fracción del tiempo con la acción correcta", async () => {
    const { agreement } = await import("@/lib/visionInference");
    const truth = [{ start: 0, end: 2, label: "NA" }, { start: 2, end: 4, label: "pick up leg" }];
    expect(agreement(truth, truth, 4)).toBeCloseTo(1);
    expect(agreement([{ start: 0, end: 4, label: "NA" }], truth, 4)).toBeCloseTo(0.5);
  });
});
