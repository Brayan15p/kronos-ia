/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import { describe, expect, it } from "vitest";
import { MAX_VIDEO_BYTES, advanceStatus, formatBytes, formatDuration, nextStep, rejectReason, summarize } from "@/lib/visionLibrary";

describe("biblioteca de videos del laboratorio", () => {
  it("acepta videos y rechaza lo demás con un motivo claro", () => {
    expect(rejectReason({ name: "ensamble.mp4", type: "video/mp4", size: 5e6 })).toBeNull();
    expect(rejectReason({ name: "clip.MOV", type: "", size: 5e6 })).toBeNull();
    expect(rejectReason({ name: "foto.jpg", type: "image/jpeg", size: 5e6 })).toMatch(/no es un video/);
    expect(rejectReason({ name: "vacio.mp4", type: "video/mp4", size: 0 })).toMatch(/vacío/);
    expect(rejectReason({ name: "enorme.mp4", type: "video/mp4", size: MAX_VIDEO_BYTES + 1 })).toMatch(/máximo/);
  });

  it("el estado solo avanza", () => {
    expect(advanceStatus("nuevo", "analizado")).toBe("analizado");
    expect(advanceStatus("reconocido", "analizado")).toBe("reconocido");
    expect(advanceStatus("analizado", "reconocido")).toBe("reconocido");
  });

  it("formatea tamaños y duraciones", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(250 * 1024 ** 2)).toBe("250 MB");
    expect(formatDuration(78)).toBe("1:18");
    expect(formatDuration(NaN)).toBe("—");
    expect(formatDuration(0)).toBe("—");
  });

  it("resume la biblioteca ignorando duraciones inválidas", () => {
    const s = summarize([{ status: "nuevo", duration: 60 }, { status: "reconocido", duration: 120 }, { status: "analizado", duration: NaN }]);
    expect(s).toEqual({ total: 3, reconocidos: 1, minutos: 3 });
  });

  it("sugiere un único siguiente paso según el avance", () => {
    const seg = (needsReview: boolean) => ({ step: 0, start: 0, end: 1, duration: 1, confidence: 1, needsReview });
    const rec = (needsReview: boolean) => ({ stepNames: ["A"], segments: [seg(needsReview)], origin: "auto" as const, at: "" });
    expect(nextStep([]).tab).toBe("videos");
    expect(nextStep([{ status: "nuevo" }]).text).toMatch(/Enseña/);
    expect(nextStep([{ status: "reconocido", recognition: rec(true) }], true).text).toMatch(/Revisa 1/);
    expect(nextStep([{ status: "reconocido", recognition: rec(false) }, { status: "nuevo" }], true).tab).toBe("videos");
    expect(nextStep([{ status: "reconocido", recognition: rec(false) }], true).tab).toBe("modelo");
  });
});

describe("videos aptos para entrenar", async () => {
  const { trainable } = await import("@/lib/visionLibrary");
  const seg = (needsReview: boolean) => ({ step: 0, start: 0, end: 1, duration: 1, confidence: 1, needsReview });
  const teaching = { videoId: "m", stepNames: ["A", "B"], spans: [], at: "" };
  const v = (id: string, names: string[], doubt: boolean, empty = false) => ({
    id, name: id, size: 1, duration: 1, addedAt: "", status: "reconocido" as const, thumb: "", blob: new Blob(),
    recognition: { stepNames: names, segments: empty ? [] : [seg(false), seg(doubt)], origin: "corregido" as const, at: "" },
  });
  it("solo entran videos con todo confirmado y los mismos pasos", () => {
    const list = [v("ok", ["A", "B"], false), v("dudoso", ["A", "B"], true), v("otros", ["A"], false), v("vacio", ["A", "B"], false, true)];
    expect(trainable(list, teaching).map((x) => x.id)).toEqual(["ok"]);
    expect(trainable(list, null)).toEqual([]);
  });
});
