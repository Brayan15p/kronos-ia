/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { cycleAt, cyclesOf, expectedOrder, poseAt, verifyAlerts, type OverlaySpan } from "@/lib/visionOverlay";

const sp = (start: number, end: number, label: string, needsReview = false): OverlaySpan =>
  ({ start, end, label, es: label, confidence: needsReview ? 0.4 : 0.9, needsReview });

// Dos ciclos A-B-C; en el segundo se salta B.
const spans = [sp(0, 1, "NA"), sp(1, 3, "A"), sp(3, 5, "B"), sp(5, 7, "C"), sp(7, 9, "A"), sp(9, 11, "C"), sp(11, 11.2, "B"), sp(11.2, 12, "NA")];

describe("capas sobre el video", () => {
  it("deduce el orden esperado por primera aparición, o usa el conocido", () => {
    expect(expectedOrder(spans)).toEqual(["A", "B", "C"]);
    expect(expectedOrder(spans, ["C", "A"])).toEqual(["C", "A"]);
  });
  it("parte el video en ciclos cuando reaparece el primer paso (ignora tramos cortos)", () => {
    const c = cyclesOf(spans, ["A", "B", "C"]);
    expect(c.map((x) => [x.index, x.start, x.end, x.steps])).toEqual([[1, 1, 7, ["A", "B", "C"]], [2, 7, 11, ["A", "C"]]]);
    expect(cycleAt(c, 0.5)).toBeNull();
    expect(cycleAt(c, 6)?.index).toBe(1);
    expect(cycleAt(c, 8)?.index).toBe(2);
  });
  it("repetir pasos dentro del ciclo no abre otro ciclo", () => {
    const legs = [sp(0, 1, "tomar"), sp(1, 4, "enroscar"), sp(4, 5, "tomar"), sp(5, 8, "enroscar"), sp(8, 10, "voltear"), sp(10, 11, "tomar")];
    const order = expectedOrder(legs);
    expect(order).toEqual(["tomar", "enroscar", "voltear"]);
    expect(cyclesOf(legs, order).map((c) => [c.start, c.end])).toEqual([[0, 10], [10, 11]]);
    expect(verifyAlerts(legs, order)).toEqual([]);
  });
  it("avisa del paso saltado, del orden y de lo dudoso", () => {
    expect(verifyAlerts(spans, ["A", "B", "C"])).toEqual([{ t: 9, kind: "skip", message: "Ciclo 2: se saltó B", labels: ["B"] }]);
    const disorder = [sp(0, 2, "A"), sp(2, 4, "C"), sp(4, 6, "B", true)];
    const a = verifyAlerts(disorder, ["A", "B", "C"], (l) => `paso ${l}`);
    expect(a.map((x) => x.kind)).toEqual(["skip", "order", "review"]);
    expect(a[0].message).toBe("Ciclo 1: se saltó paso B");
  });
  it("interpola la pose entre muestras y usa la más cercana si cambian las manos", () => {
    const box = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const s = [
      { t: 0, pose: { box, points: [[{ x: 0, y: 0 }]] } },
      { t: 1, pose: { box: { ...box, x: 0.2 }, points: [[{ x: 1, y: 1 }]] } },
      { t: 2, pose: { box, points: [] } },
    ];
    const mid = poseAt(s, 0.5)!;
    expect(mid.box.x).toBeCloseTo(0.1);
    expect(mid.points[0][0].x).toBeCloseTo(0.5);
    expect(poseAt(s, 1.8)!.points).toEqual([]);
    expect(poseAt(s, 9)).toBeNull();
    expect(poseAt([], 1)).toBeNull();
  });
});
