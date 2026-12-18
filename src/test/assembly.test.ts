/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { PRODUCTS, assemblyAt, assemblyProgress, readStep } from "@/lib/assembly";

const lack = PRODUCTS.Lack_Side_Table, kallax = PRODUCTS.Kallax_Shelf_Drawer;
const sp = (start: number, end: number, es: string) => ({ start, end, label: es, es });

describe("estructura del ensamble", () => {
  it("lee la parte y la acción del nombre del paso", () => {
    expect(readStep(lack, "Enroscar pata (girar)")).toEqual({ part: "leg", role: "install" });
    expect(readStep(lack, "Tomar pata")).toEqual({ part: "leg", role: "take" });
    expect(readStep(lack, "Voltear mesa")).toEqual({ part: "top", role: "flip" });
    expect(readStep(kallax, "Alinear agujeros del panel lateral con espigas").part).toBe("side");
    expect(readStep(kallax, "Deslizar fondo del cajón")).toEqual({ part: "bottom", role: "install" });
    expect(readStep(lack, "Limpiar").part).toBeNull();
  });
  it("cuenta las partes montadas y la que se está montando", () => {
    const spans = [sp(0, 2, "Tomar pata"), sp(2, 10, "Enroscar pata (girar)"), sp(10, 11, "NA"), sp(11, 20, "Enroscar pata (girar)")];
    const at = (t: number) => assemblyAt(lack, spans, t).find((p) => p.id === "leg")!;
    expect(at(1)).toMatchObject({ done: 0, total: 4, active: true });
    expect(at(10.5)).toMatchObject({ done: 1, active: false });
    expect(at(15)).toMatchObject({ done: 1, active: true });
    expect(at(25).done).toBe(2);
    expect(assemblyAt(lack, spans, 0)[0]).toMatchObject({ id: "top", base: true, done: 1 });
    const pins = assemblyAt(kallax, [sp(0, 3, "Insertar pasador del cajón")], 5).find((p) => p.id === "pin")!;
    expect(pins.done).toBe(4);
    expect(assemblyProgress(assemblyAt(lack, spans, 25))).toBeCloseTo(0.5);
  });
});
