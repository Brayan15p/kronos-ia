/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { distanceBetween, fmtDistance, heatGrid, legs, motionUntil, shoulderWidth, trailAt, wristTrack, type BodyPoint, type MotionSample } from "@/lib/motion";

/** Cuerpo con hombros a 0,1 de distancia (= 40 cm) y muñecas en lx, rx. */
function body(lx: number, rx: number, v = 1): BodyPoint[] {
  const b: BodyPoint[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
  b[11] = { x: 0.45, y: 0.3, v: 1 }; b[12] = { x: 0.55, y: 0.3, v: 1 };
  b[15] = { x: lx, y: 0.6, v }; b[16] = { x: rx, y: 0.6, v };
  return b;
}
const s = (t: number, lx: number, rx: number, v = 1): MotionSample => ({ t, pose: { body: body(lx, rx, v) } });

describe("seguimiento del movimiento", () => {
  // Mano izquierda se mueve 0,05 por muestra (= 20 cm); la derecha queda quieta (temblor de 0,001).
  const samples = [s(0, 0.3, 0.7), s(0.5, 0.35, 0.701), s(1, 0.4, 0.7), s(3, 0.45, 0.7), s(3.5, 0.45, 0.7, 0.2)];
  const track = wristTrack(samples, 1);
  const unit = shoulderWidth(samples, 1)!;
  const all = legs(track, unit);

  it("mide con el ancho de hombros como regla y descarta temblor y saltos", () => {
    expect(unit).toBeCloseTo(0.1);
    const m = motionUntil(all);
    expect(m.left).toBeCloseTo(40); // el salto de 1 s a 3 s no suma
    expect(m.right).toBe(0);
    expect(m.moving).toBeCloseTo(1);
    expect(motionUntil(all, 0.5).left).toBeCloseTo(20);
    expect(motionUntil(all, 1).speed).toBeCloseTo(40);
    expect(distanceBetween(all, 0, 0.5)).toBeCloseTo(20);
  });
  it("corta la estela cuando se pierde la mano y respeta la ventana", () => {
    expect(trailAt(track, 1, 2).l.map((p) => p.t)).toEqual([0, 0.5, 1]);
    expect(trailAt(track, 3.5, 2).l).toEqual([]);
    expect(trailAt(track, 3.5, 2).r.map((p) => p.t)).toEqual([]);
  });
  it("cuenta las zonas de trabajo y formatea distancias", () => {
    const g = heatGrid(samples, 10, 10);
    expect(g.max).toBeGreaterThan(0);
    expect(g.cells.reduce((a, b) => a + b, 0)).toBe(8); // 4 muestras visibles × 2 manos
    expect(fmtDistance(85.4)).toBe("85 cm");
    expect(fmtDistance(320)).toBe("3,2 m");
    expect(shoulderWidth([{ t: 0 }], 1)).toBeNull();
  });
});
