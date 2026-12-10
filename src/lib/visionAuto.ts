/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Revisar automático: el usuario enseña los pasos UNA vez (en un video) y Kronos reconoce las
// operaciones de todos los demás videos del laboratorio. Lógica pura y probada; la memoria de
// operaciones (vecinos más cercanos sobre DINOv2) es la misma de operationMemory.ts, pero los
// ejemplos salen del video enseñado y se aplican a otro video.
import {
  buildMemory, classify, contextualize, l2normalize, missingSteps, NO_STEP, smoothLabels, toSegments,
  type Sample, type Segment, type TaughtSpan,
} from "@/lib/browserOps/operationMemory";

/** Muestras por segundo del modo por referencia (las mismas que usa el panel «Revisar»). */
export const REF_FPS = 4;

/** Lo que el usuario enseñó: nombres de los pasos y dónde ocurre cada uno en el video maestro. */
export type Teaching = { videoId: string; stepNames: string[]; spans: TaughtSpan[]; at: string };

/** Resultado guardado por video: tramos, de dónde salieron y cuánto queda por revisar. */
export type Recognition = {
  stepNames: string[];
  segments: Segment[];
  /** "auto" = propuesto por Kronos; "enseñado" = el video maestro; "corregido" = el usuario lo revisó. */
  origin: "auto" | "enseñado" | "corregido";
  at: string;
  /** Con qué se reconoció: "referencia" o la versión del modelo propio ("v2"). */
  model?: string;
};

/** Reconoce las operaciones de `target` usando los ejemplos marcados en el video maestro. */
export function recognizeWithTeacher(teacher: Sample[], teaching: Pick<Teaching, "spans" | "stepNames">, target: Sample[], dt = 1 / REF_FPS) {
  const stepCount = teaching.stepNames.length;
  const tVecs = contextualize(teacher.map((s) => l2normalize(s.vec)));
  const memory = buildMemory(tVecs, teacher.map((s) => s.t), teaching.spans, stepCount);
  const missing = missingSteps(memory);
  if (!target.length) return { segments: [] as Segment[], missing };
  const vecs = contextualize(target.map((s) => l2normalize(s.vec)));
  const preds = classify(memory, vecs);
  const labels = smoothLabels(preds.map((p) => p.step));
  return { segments: toSegments(target.map((s) => s.t), labels, preds, memory.threshold, dt), missing };
}

/** Cuánto del video hay que revisar: fracción del tiempo y número de tramos dudosos. */
export function reviewSummary(segments: Segment[]) {
  const total = segments.reduce((a, s) => a + s.duration, 0);
  const doubt = segments.filter((s) => s.needsReview);
  const doubtTime = doubt.reduce((a, s) => a + s.duration, 0);
  return { share: total > 0 ? doubtTime / total : 0, count: doubt.length };
}

/**
 * Corrección de un tramo con un clic: se le asigna el paso elegido (o «sin paso») y queda confirmado.
 * Si el tramo corregido queda igual a un vecino, se unen para no dejar cortes artificiales.
 */
export function correctSegment(segments: Segment[], index: number, step: number): Segment[] {
  if (index < 0 || index >= segments.length) return segments;
  const out = segments.map((s, i) => (i === index ? { ...s, step, needsReview: false, confidence: 1 } : { ...s }));
  const merged: Segment[] = [];
  for (const s of out) {
    const last = merged[merged.length - 1];
    if (last && last.step === s.step && !last.needsReview && !s.needsReview) {
      const conf = (last.confidence * last.duration + s.confidence * s.duration) / (last.duration + s.duration);
      merged[merged.length - 1] = { ...last, end: s.end, duration: s.end - last.start, confidence: conf };
    } else merged.push(s);
  }
  return merged;
}

/** Confirma todo lo que queda: el usuario acepta la propuesta tal cual. */
export const confirmAll = (segments: Segment[]): Segment[] => segments.map((s) => ({ ...s, needsReview: false }));

/** Tramos enseñados (en orden) a partir de las marcas de inicio de cada paso y el fin del ciclo. */
export function spansFromMarks(marks: number[], end: number): TaughtSpan[] {
  const all = [...marks, end];
  return marks.map((m, i) => ({ step: i, start: m, end: all[i + 1] }));
}

export const stepLabel = (step: number, names: string[]) => (step === NO_STEP ? "Sin paso" : names[step] ?? `Paso ${step + 1}`);

/** Mensaje entendible para el usuario a partir del error técnico del análisis. */
export function friendlyError(message: string): string {
  if (/MEDIA_ERR|decode|codec|format/i.test(message)) return "el navegador no puede leer este video. Conviértelo a MP4 (H.264) y vuelve a subirlo.";
  if (/fetch|network|backend|Failed to load|404/i.test(message)) return "no se pudo descargar el modelo de visión. Revisa la conexión a internet y reintenta.";
  return message || "error desconocido.";
}
