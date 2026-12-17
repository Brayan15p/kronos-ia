/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { clock, etaSeconds, operationCounter, spanIndexAt, stepTotalsUntil, type OverlaySpan } from "@/lib/visionOverlay";

const sp = (start: number, end: number, label: string): OverlaySpan => ({ start, end, label, es: label, confidence: 0.9, needsReview: false });
const spans = [sp(0, 2, "NA"), sp(2, 5, "A"), sp(5, 6, "B"), sp(6, 9, "A"), sp(9, 10, "NA")];

describe("visionOverlay", () => {
  it("encuentra el tramo del instante, con bordes semiabiertos", () => {
    expect(spanIndexAt(spans, 0)).toBe(0);
    expect(spanIndexAt(spans, 2)).toBe(1);
    expect(spanIndexAt(spans, 4.99)).toBe(1);
    expect(spanIndexAt(spans, 5)).toBe(2);
    expect(spanIndexAt(spans, 10)).toBe(-1);
    expect(spanIndexAt([], 1)).toBe(-1);
  });
  it("acumula tiempo por paso hasta t, sin NA", () => {
    expect(stepTotalsUntil(spans)).toEqual([
      { label: "A", es: "A", seconds: 6, count: 2 },
      { label: "B", es: "B", seconds: 1, count: 1 },
    ]);
    expect(stepTotalsUntil(spans, 3.5)).toEqual([{ label: "A", es: "A", seconds: 1.5, count: 1 }]);
  });
  it("cuenta operaciones empezadas", () => {
    expect(operationCounter(spans, 1)).toEqual({ done: 0, total: 3 });
    expect(operationCounter(spans, 6)).toEqual({ done: 3, total: 3 });
  });
  it("estima lo que falta y formatea", () => {
    expect(etaSeconds(0, 10, 100)).toBeNull();
    expect(etaSeconds(5, 10, 200)).toBeCloseTo(1);
    expect(etaSeconds(12, 10, 200)).toBe(0);
    expect(clock(65.4)).toBe("1:05");
    expect(clock(-3)).toBe("0:00");
  });
});
