/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Reconocimiento de operaciones (experimental): validación Zod, estados de error, revisión y exportación,
// y flujo del panel contra un motor simulado en fetch. Datos SINTÉTICOS: no son predicciones reales.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  JobSchema, applyCorrection, toCsv, toReviewable, isOperationRecognitionEnabled, EXPERIMENTAL_FLAG_KEY,
  engine, type AnalysisResult,
} from "@/lib/operationRecognition";
import OperationRecognitionPanel from "@/components/VisionAI/OperationRecognitionPanel";

const RESULT: AnalysisResult = {
  analysis_id: "a1", model_version: "kronos-har-test", taxonomy_version: "ikea_asm_v1.3_33",
  video_duration_ms: 4000, fps: 25, provenance: "SINTÉTICO (prueba)", warnings: ["prueba"],
  segments: [
    { start_ms: 0, end_ms: 1500, duration_ms: 1500, label: "NA", label_es: "Sin acción (fondo)", is_background: true, confidence: 0.9, needs_review: false },
    { start_ms: 1500, end_ms: 4000, duration_ms: 2500, label: "pick up leg", label_es: "Tomar pata", is_background: false, confidence: 0.4, needs_review: true },
  ],
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("contratos y revisión", () => {
  it("rechaza respuestas con formato inválido", () => {
    expect(JobSchema.safeParse({ analysis_id: "x", status: "rarísimo" }).success).toBe(false);
    const bad = { ...RESULT, segments: [{ ...RESULT.segments[0], start_ms: 10, end_ms: 5 }] };
    expect(JobSchema.safeParse({ analysis_id: "a", status: "completed", progress: 1, model_id: "m", error: null, result: bad }).success).toBe(false);
  });

  it("corrige etiquetas, ignora intervalos inválidos y exporta CSV", () => {
    let rows = toReviewable(RESULT);
    rows = applyCorrection(rows, "a1-1", { label: "spin leg" });
    expect(rows[1].status).toBe("corregido");
    expect(rows[1].original.label).toBe("pick up leg");
    const same = applyCorrection(rows, "a1-0", { start_ms: 3000, end_ms: 100 });
    expect(same[0]).toEqual(rows[0]);
    const csv = toCsv(rows).split("\n");
    expect(csv).toHaveLength(3);
    expect(csv[2]).toContain("pick up leg");
    expect(csv[2]).toContain("spin leg");
    expect(csv[2]).toContain("2.50");
  });

  it("la bandera experimental está apagada por defecto", () => {
    localStorage.removeItem(EXPERIMENTAL_FLAG_KEY);
    expect(isOperationRecognitionEnabled()).toBe(false);
    localStorage.setItem(EXPERIMENTAL_FLAG_KEY, "1");
    expect(isOperationRecognitionEnabled()).toBe(true);
    localStorage.removeItem(EXPERIMENTAL_FLAG_KEY);
  });

  it("motor sin conexión → error 'offline'", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("net"))));
    await expect(engine.health()).rejects.toMatchObject({ code: "offline" });
    vi.unstubAllGlobals();
  });
});

describe("panel", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    vi.unstubAllGlobals();
  });

  const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };

  async function render(fetchImpl: (u: string, i?: RequestInit) => Promise<Response>) {
    vi.stubGlobal("fetch", vi.fn(fetchImpl));
    root = createRoot(host!);
    await act(async () => root!.render(React.createElement(OperationRecognitionPanel, { pollMs: 1 })));
    await flush();
  }
  async function pickAndAnalyze() {
    const input = host!.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File(["x"], "v.mp4", { type: "video/mp4" })] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    const btn = Array.from(host!.querySelectorAll("button")).find((b) => b.textContent === "Analizar")!;
    await act(async () => btn.click());
    await flush();
  }

  it("motor sin modelo: lo dice explícitamente y no muestra resultados", async () => {
    await render((u) => u.endsWith("/health") ? json({ status: "ok", models_available: 0, engine: "kronos-ai", version: "0.1.0" })
      : u.endsWith("/v1/models") ? json({ models: [] })
      : json({ detail: { code: "model_unavailable", message: "x" } }, 503));
    expect(host!.querySelector('[data-testid="engine-status"]')!.textContent).toContain("conectado");
    await pickAndAnalyze();
    expect(host!.querySelector('[role="alert"]')!.textContent).toContain("no tiene un modelo entrenado");
    expect(host!.querySelector("table")).toBeNull();
  });

  it("flujo completo: análisis → línea de tiempo y tabla", async () => {
    const model = { id: "m", model_version: "kronos-har-test", encoder: "r3d_18", head: "mstcn", taxonomy_version: "t", provenance: "p", test_metrics: null };
    let polls = 0;
    await render((u, init) => {
      if (u.endsWith("/health")) return json({ status: "ok", models_available: 1, engine: "kronos-ai", version: "0.1.0" });
      if (u.endsWith("/v1/models")) return json({ models: [model] });
      if (init?.method === "POST") return json({ analysis_id: "a1", status: "queued", progress: 0, model_id: "m", error: null, result: null }, 202);
      polls++;
      return json(polls < 2
        ? { analysis_id: "a1", status: "processing", progress: 0.5, model_id: "m", error: null, result: null }
        : { analysis_id: "a1", status: "completed", progress: 1, model_id: "m", error: null, result: RESULT });
    });
    await pickAndAnalyze();
    await flush();
    const rows = host!.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    expect(host!.textContent).toContain("Tomar pata");
    expect(host!.querySelectorAll('[aria-label="Línea de tiempo"] button')).toHaveLength(2);
  });
});
