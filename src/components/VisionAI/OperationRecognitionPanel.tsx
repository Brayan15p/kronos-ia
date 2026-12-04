/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Reconocimiento de operaciones — Experimental.
// Analiza un video grabado con el motor local de IA (ai/, FastAPI en 127.0.0.1) y muestra la línea de
// tiempo de operaciones para revisión humana. Detrás de bandera: no se muestra en producción por defecto.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Brain, Download, FileVideo, PlugZap, RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";
import {
  engine, toReviewable, applyCorrection, saveReviews, toCsv, download, DEFAULT_ENGINE_URL,
  type AnalysisResult, type EngineModel, type Job, type ReviewedSegment, EngineError,
} from "@/lib/operationRecognition";

const PALETTE = ["#64748b", "#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#ec4899",
  "#84cc16", "#f97316", "#6366f1", "#06b6d4"];
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;

interface Props { engineUrl?: string; pollMs?: number }

const OperationRecognitionPanel: React.FC<Props> = ({ engineUrl = DEFAULT_ENGINE_URL, pollMs = 1000 }) => {
  const [online, setOnline] = useState<"checking" | "online" | "offline">("checking");
  const [models, setModels] = useState<EngineModel[]>([]);
  const [modelId, setModelId] = useState<string>();
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>();
  const [job, setJob] = useState<Job | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [rows, setRows] = useState<ReviewedSegment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const connect = useCallback(async () => {
    setOnline("checking");
    try {
      await engine.health(engineUrl);
      const m = await engine.models(engineUrl);
      setModels(m.models);
      setModelId((cur) => cur ?? m.models[0]?.id);
      setOnline("online");
    } catch {
      setOnline("offline");
    }
  }, [engineUrl]);
  useEffect(() => { void connect(); }, [connect]);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  // Sondeo del trabajo mientras está en cola o procesando
  useEffect(() => {
    if (!job || !["queued", "processing"].includes(job.status)) return;
    const t = setTimeout(async () => {
      try {
        const j = await engine.job(job.analysis_id, engineUrl);
        setJob(j);
        if (j.status === "completed" && j.result) {
          setResult(j.result);
          setRows(toReviewable(j.result));
        }
        if (j.status === "failed") setError(j.error ?? "El análisis falló.");
      } catch (e) {
        setError((e as Error).message);
        setJob(null);
      }
    }, pollMs);
    return () => clearTimeout(t);
  }, [job, engineUrl, pollMs]);

  const onFile = (f: File | null) => {
    setFile(f); setResult(null); setRows([]); setError(null); setJob(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(f ? URL.createObjectURL(f) : undefined);
  };

  const analyze = async () => {
    if (!file) return;
    setError(null); setResult(null); setRows([]);
    try {
      setJob(await engine.create(file, modelId, engineUrl));
    } catch (e) {
      const err = e as EngineError;
      setError(err.code === "model_unavailable"
        ? "El motor está conectado pero no tiene un modelo entrenado. Entrénalo con ai/ (ver ai/README.md)."
        : err.message);
    }
  };

  const labels = useMemo(() => Array.from(new Set(rows.map((r) => r.corrected.label))).sort(), [rows]);
  const color = (l: string) => (l === "NA" ? "#334155" : PALETTE[(labels.indexOf(l) % (PALETTE.length - 1)) + 1]);
  const total = result?.video_duration_ms || 1;
  const reviewed = rows.filter((r) => r.status !== "pendiente").length;

  return (
    <section className="glass-card p-4 space-y-4" aria-label="Reconocimiento de operaciones">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-primary" />
          <h3 className="font-semibold">Reconocimiento de operaciones — Experimental</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span data-testid="engine-status" className={online === "online" ? "text-emerald-500" : "text-amber-500"}>
            <PlugZap className="inline w-3.5 h-3.5 mr-1" />
            {online === "online" ? "Motor de IA conectado" : online === "offline" ? "Motor de IA sin conexión" : "Conectando…"}
          </span>
          <button className="btn-secondary-glass text-xs flex items-center gap-1" onClick={() => void connect()}>
            <RefreshCw className="w-3.5 h-3.5" /> Reintentar
          </button>
        </div>
      </header>

      {online === "offline" && (
        <p className="text-xs text-muted-foreground">
          Inicia el motor local en tu computador: <code>cd ai && python -m kronos_ai.cli serve</code>.
          El video no sale de tu equipo.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="btn-secondary-glass flex items-center gap-2 cursor-pointer text-xs">
          <FileVideo className="w-4 h-4" /> Cargar video
          <input aria-label="Video" type="file" accept="video/*" className="hidden"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
        </label>
        {file && <span className="text-xs text-muted-foreground">{file.name}</span>}
        <select aria-label="Modelo" className="bg-transparent border rounded px-2 py-1 text-xs"
          value={modelId ?? ""} onChange={(e) => setModelId(e.target.value)} disabled={!models.length}>
          {!models.length && <option value="">Sin modelos</option>}
          {models.map((m) => <option key={m.id} value={m.id}>{m.model_version}</option>)}
        </select>
        <button className="btn-primary-glass text-xs" onClick={() => void analyze()}
          disabled={!file || online !== "online" || job?.status === "processing" || job?.status === "queued"}>
          Analizar
        </button>
      </div>

      {job && ["queued", "processing"].includes(job.status) && (
        <div className="text-xs" role="status">
          {job.status === "queued" ? "En cola…" : "Procesando…"} {Math.round(job.progress * 100)} %
          <div className="h-1.5 bg-muted rounded mt-1"><div className="h-1.5 bg-primary rounded" style={{ width: `${job.progress * 100}%` }} /></div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-500"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />{error}</p>}

      {videoUrl && <video ref={videoRef} src={videoUrl} controls className="w-full max-h-72 rounded bg-black" />}

      {result && (
        <>
          <div className="text-[11px] text-muted-foreground space-y-0.5">
            <div>Modelo {result.model_version} · taxonomía {result.taxonomy_version} · {fmt(result.video_duration_ms)}</div>
            {result.warnings.map((w) => <div key={w}>⚠ {w}</div>)}
          </div>
          <div className="relative h-8 w-full rounded overflow-hidden flex" aria-label="Línea de tiempo">
            {rows.map((r) => (
              <button key={r.review_id} title={`${r.corrected.label} (${fmt(r.corrected.start_ms)}–${fmt(r.corrected.end_ms)})`}
                style={{ width: `${((r.corrected.end_ms - r.corrected.start_ms) / total) * 100}%`, background: color(r.corrected.label) }}
                className="h-full border-r border-background/40"
                onClick={() => { if (videoRef.current) videoRef.current.currentTime = r.corrected.start_ms / 1000; }} />
            ))}
          </div>
          <div className="overflow-auto max-h-80">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-muted-foreground">
                <th>Operación</th><th>Inicio</th><th>Fin</th><th>Duración</th><th>Confianza</th><th>Revisión</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => {
                  const seg = result.segments[Number(r.review_id.split("-").pop())];
                  return (
                    <tr key={r.review_id} className="border-t border-border/40">
                      <td>
                        <input aria-label={`Etiqueta ${r.review_id}`} className="bg-transparent w-full" value={r.corrected.label}
                          onChange={(e) => setRows((rs) => applyCorrection(rs, r.review_id, { label: e.target.value }))} />
                        {seg?.label_es && <div className="text-[10px] text-muted-foreground">{seg.label_es}</div>}
                      </td>
                      <td>{fmt(r.corrected.start_ms)}</td>
                      <td>{fmt(r.corrected.end_ms)}</td>
                      <td>{((r.corrected.end_ms - r.corrected.start_ms) / 1000).toFixed(1)} s</td>
                      <td className={seg?.needs_review ? "text-amber-500" : ""}>{(r.original.confidence * 100).toFixed(0)} %</td>
                      <td>
                        {r.status === "pendiente" ? (
                          <button className="text-emerald-500" aria-label={`Aprobar ${r.review_id}`}
                            onClick={() => setRows((rs) => rs.map((x) => x.review_id === r.review_id ? { ...x, status: "aprobado" } : x))}>
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        ) : r.status}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            <span className="text-muted-foreground">{reviewed}/{rows.length} revisados</span>
            <button className="btn-secondary-glass flex items-center gap-1"
              onClick={() => { saveReviews(rows); download(`operaciones_${result.analysis_id}.csv`, toCsv(rows), "text/csv"); }}>
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button className="btn-secondary-glass flex items-center gap-1"
              onClick={() => { saveReviews(rows); download(`operaciones_${result.analysis_id}.json`, JSON.stringify({ result, review: rows }, null, 2), "application/json"); }}>
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
          </div>
        </>
      )}
    </section>
  );
};

export default OperationRecognitionPanel;
