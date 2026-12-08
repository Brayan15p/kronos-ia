/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, it, expect } from "vitest";
import { BASELINE, FURNITURE, TARGETS, parseResults, passes } from "@/lib/visionTraining";

describe("Vision AI · entrenamiento", () => {
  it("los 4 muebles de IKEA ASM están disponibles y la silla no", () => {
    expect(FURNITURE.filter(f => f.disponible).map(f => f.id)).toEqual(
      ["Lack_Side_Table", "Lack_Coffee_Table", "Lack_TV_Bench", "Kallax_Shelf_Drawer"]);
    expect(FURNITURE.find(f => f.id === "silla")?.disponible).toBe(false);
  });

  it("los resultados verificados coinciden con docs/AI_EXPERIMENTS.md", () => {
    const hands = BASELINE.find(b => b.encoder === "hands_dino")!;
    expect([hands.exactitud, hands.f1_50, hands.edit]).toEqual([80.0, 58.2, 72.5]);
    const vmae = BASELINE.find(b => b.encoder === "videomae" && b.head === "mstcn")!;
    expect(vmae.f1_50).toBe(66.8);
  });

  it("las metas se evalúan igual que en report.py", () => {
    const t = Object.fromEntries(TARGETS.map(x => [x.metric, x]));
    expect(passes(61, t["f1@50"])).toBe(true);
    expect(passes(59, t["f1@50"])).toBe(false);
    expect(passes(1.0, t["oversegmentation_ratio"])).toBe(true);
    expect(passes(0.12, t["ece"])).toBe(false);
    expect(passes(null, t["ece"])).toBeNull();
  });

  it("acepta el archivo de resultados del entrenamiento y rechaza otros", () => {
    const ok = parseResults(JSON.stringify({ schema: "kronos-vision-resultados/1", run: "piloto", generated_at: "2026-12-08T00:00:00Z",
      experiments: [{ id: "hands_dino+mstcn_mt", encoder: "hands_dino", head: "mstcn_mt", status: "ejecutado",
        history: [{ epoch: 0, lr: 0.001, loss: 2, val_loss: 2.1, val_acc: 0.4 }] }] }));
    expect(ok.experiments[0].history?.[0].val_loss).toBe(2.1);
    expect(() => parseResults("{no json")).toThrow(/JSON/);
    expect(() => parseResults(JSON.stringify({ hola: 1 }))).toThrow(/Kronos/);
  });
});
