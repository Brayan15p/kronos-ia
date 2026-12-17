/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { stepDone, trainingChecklist, type GuideInput } from "@/lib/visionGuide";

const base: GuideInput = { videos: 0, taught: false, doubtful: 0, ready: 0, ownActive: null };
const firstPending = (g: GuideInput) => trainingChecklist(g).find((i) => !i.done)?.id;

describe("guía para entrenar", () => {
  it("sin videos, lo primero es subirlos", () => {
    expect(firstPending(base)).toBe("videos");
    expect(stepDone("videos", base)).toBe(false);
  });

  it("con videos pero sin enseñar, pide enseñar los pasos en «Enseñar y revisar»", () => {
    const g = { ...base, videos: 3 };
    expect(firstPending(g)).toBe("enseñar");
    expect(trainingChecklist(g).find((i) => i.id === "enseñar")?.tab).toBe("revisar");
  });

  it("con tramos dudosos, pide confirmarlos y dice cuántos", () => {
    const g = { ...base, videos: 3, taught: true, doubtful: 2, ready: 1 };
    const item = trainingChecklist(g).find((i) => i.id === "revisar")!;
    expect(item.done).toBe(false);
    expect(item.detail).toMatch(/2 video/);
    expect(stepDone("revisar", g)).toBe(false);
  });

  it("todo confirmado: lo que sigue es entrenar; con modelo activo no falta nada", () => {
    const g = { ...base, videos: 3, taught: true, ready: 3 };
    expect(firstPending(g)).toBe("entrenar");
    expect(stepDone("revisar", g)).toBe(true);
    expect(firstPending({ ...g, ownActive: 1 })).toBeUndefined();
    expect(stepDone("modelo", { ...g, ownActive: 1 })).toBe(true);
  });
});
