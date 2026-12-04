/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Cliente del motor local de reconocimiento de operaciones (Kronos Intelligence Engine, experimental).
// El video se envía SOLO al motor local (127.0.0.1); nada sale del computador del usuario.
// Las respuestas se validan con Zod: si el motor no tiene modelo, se informa; nunca se simulan resultados.
import { z } from "zod";

export const DEFAULT_ENGINE_URL = "http://127.0.0.1:8765";
export const EXPERIMENTAL_FLAG_KEY = "kronos.experimental.operations";
export const REVIEWS_KEY = "kronos.operationReviews.v1";

/** El módulo solo aparece si se activa explícitamente (variable de build o bandera local). */
export function isOperationRecognitionEnabled(): boolean {
  if (import.meta.env.VITE_EXPERIMENTAL_OPERATIONS === "true") return true;
  try {
    return localStorage.getItem(EXPERIMENTAL_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export const HealthSchema = z.object({
  status: z.string(),
  models_available: z.number().int().nonnegative(),
  engine: z.string(),
  version: z.string(),
});

export const ModelSchema = z.object({
  id: z.string(),
  model_version: z.string(),
  encoder: z.string(),
  head: z.string(),
  taxonomy_version: z.string(),
  provenance: z.string(),
  test_metrics: z.record(z.number()).nullable().optional(),
});
export const ModelsSchema = z.object({ models: z.array(ModelSchema) });

export const SegmentSchema = z.object({
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().nonnegative(),
  duration_ms: z.number().int().nonnegative(),
  label: z.string(),
  label_es: z.string().nullable(),
  is_background: z.boolean(),
  confidence: z.number().min(0).max(1),
  needs_review: z.boolean(),
}).refine((s) => s.end_ms >= s.start_ms, { message: "end_ms < start_ms" });

export const ResultSchema = z.object({
  analysis_id: z.string(),
  model_version: z.string(),
  taxonomy_version: z.string(),
  video_duration_ms: z.number().int().nonnegative(),
  fps: z.number().positive(),
  segments: z.array(SegmentSchema),
  warnings: z.array(z.string()),
  provenance: z.string(),
});

export const JobSchema = z.object({
  analysis_id: z.string(),
  status: z.enum(["queued", "processing", "completed", "failed", "cancelled"]),
  progress: z.number().min(0).max(1),
  model_id: z.string(),
  error: z.string().nullable(),
  result: ResultSchema.nullable(),
});

export type Health = z.infer<typeof HealthSchema>;
export type EngineModel = z.infer<typeof ModelSchema>;
export type Segment = z.infer<typeof SegmentSchema>;
export type AnalysisResult = z.infer<typeof ResultSchema>;
export type Job = z.infer<typeof JobSchema>;

export class EngineError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

async function call<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new EngineError("offline", "No hay conexión con el motor local de IA.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const d = body?.detail;
    throw new EngineError(d?.code ?? `http_${res.status}`, d?.message ?? `Error ${res.status}`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new EngineError("invalid_response", "Respuesta del motor con formato inválido.");
  return parsed.data;
}

export const engine = {
  health: (base = DEFAULT_ENGINE_URL) => call(HealthSchema, `${base}/health`),
  models: (base = DEFAULT_ENGINE_URL) => call(ModelsSchema, `${base}/v1/models`),
  create: (file: File, modelId: string | undefined, base = DEFAULT_ENGINE_URL) => {
    const fd = new FormData();
    fd.append("file", file);
    if (modelId) fd.append("model_id", modelId);
    return call(JobSchema, `${base}/v1/analyses`, { method: "POST", body: fd });
  },
  job: (id: string, base = DEFAULT_ENGINE_URL) => call(JobSchema, `${base}/v1/analyses/${id}`),
  cancel: (id: string, base = DEFAULT_ENGINE_URL) =>
    fetch(`${base}/v1/analyses/${id}`, { method: "DELETE" }).then(() => undefined),
};

// ── Revisión humana ────────────────────────────────────────────────────────────

export type ReviewStatus = "pendiente" | "aprobado" | "corregido";

export interface ReviewedSegment {
  review_id: string;
  analysis_id: string;
  model_version: string;
  taxonomy_version: string;
  original: Pick<Segment, "label" | "start_ms" | "end_ms" | "confidence">;
  corrected: { label: string; start_ms: number; end_ms: number };
  status: ReviewStatus;
}

export function toReviewable(r: AnalysisResult): ReviewedSegment[] {
  return r.segments.map((s, i) => ({
    review_id: `${r.analysis_id}-${i}`,
    analysis_id: r.analysis_id,
    model_version: r.model_version,
    taxonomy_version: r.taxonomy_version,
    original: { label: s.label, start_ms: s.start_ms, end_ms: s.end_ms, confidence: s.confidence },
    corrected: { label: s.label, start_ms: s.start_ms, end_ms: s.end_ms },
    status: "pendiente",
  }));
}

export function applyCorrection(
  rows: ReviewedSegment[], id: string, patch: Partial<ReviewedSegment["corrected"]>,
): ReviewedSegment[] {
  return rows.map((r) => {
    if (r.review_id !== id) return r;
    const corrected = { ...r.corrected, ...patch };
    if (corrected.end_ms < corrected.start_ms) return r; // intervalo inválido: se ignora
    const same = corrected.label === r.original.label && corrected.start_ms === r.original.start_ms
      && corrected.end_ms === r.original.end_ms;
    return { ...r, corrected, status: same ? r.status : "corregido" };
  });
}

export function saveReviews(rows: ReviewedSegment[]): void {
  const all: Record<string, ReviewedSegment> = JSON.parse(localStorage.getItem(REVIEWS_KEY) ?? "{}");
  for (const r of rows) all[r.review_id] = r;
  localStorage.setItem(REVIEWS_KEY, JSON.stringify(all));
}

const msToS = (ms: number) => (ms / 1000).toFixed(2);

export function toCsv(rows: ReviewedSegment[]): string {
  const head = "review_id,analysis_id,model_version,label_original,inicio_s_original,fin_s_original,"
    + "confianza,label_corregida,inicio_s,fin_s,duracion_s,estado";
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [head, ...rows.map((r) => [
    r.review_id, r.analysis_id, r.model_version, esc(r.original.label), msToS(r.original.start_ms),
    msToS(r.original.end_ms), r.original.confidence.toFixed(3), esc(r.corrected.label),
    msToS(r.corrected.start_ms), msToS(r.corrected.end_ms),
    msToS(r.corrected.end_ms - r.corrected.start_ms), r.status,
  ].join(","))].join("\n");
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
