/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Operaciones en el navegador (beta, detrás de bandera).
// 1) Se carga un video grabado del puesto. 2) Kronos lo recorre: MediaPipe encuentra las manos y
// DINOv2-small (en un worker, WebGPU o WASM) convierte esa zona en vectores. 3) El supervisor marca
// los pasos de un ciclo de referencia. 4) Kronos reconoce los demás ciclos por parecido, sin entrenar
// ningún modelo, y los envía al estudio de tiempos. El video nunca sale del dispositivo.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Cpu, Download, FileVideo, Flag, Play, Send, Sparkles, X } from "lucide-react";
import { useTimeStudy, type CycleRecord } from "@/context/TimeStudyContext";
import { Embedder, type EmbedderInfo } from "@/lib/browserOps/embedder";
import { sampleVideo } from "@/lib/browserOps/videoSampler";
import {
  recognize, segmentsToCycles, segmentsToCsv, stepStats, NO_STEP,
  type Sample, type Segment, type TaughtSpan,
} from "@/lib/browserOps/operationMemory";

/** 4 instantes por segundo: resolución de 0,25 s por paso. */
const FPS = 4;
const PALETTE = ["#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#ec4899", "#84cc16",
  "#f97316", "#6366f1", "#06b6d4", "#eab308"];
const color = (step: number) => (step === NO_STEP ? "#64748b" : PALETTE[step % PALETTE.length]);
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

type Phase = "idle" | "loading-model" | "sampling" | "ready";

/** Marcas de un ciclo de referencia: inicio de cada paso y fin del ciclo (segundos o null). */
interface ReferenceCycle { starts: (number | null)[]; end: number | null }

function spansFrom(cycles: ReferenceCycle[]): { spans: TaughtSpan[]; problem: string | null } {
  const spans: TaughtSpan[] = [];
  for (const [ci, c] of cycles.entries()) {
    const marks = [...c.starts, c.end];
    if (marks.some((m) => m === null)) return { spans, problem: `Faltan marcas en el ciclo de referencia ${ci + 1}.` };
    const t = marks as number[];
    if (t.some((m, i) => i > 0 && m <= t[i - 1])) {
      return { spans, problem: `En el ciclo de referencia ${ci + 1} las marcas deben ir en orden.` };
    }
    c.starts.forEach((_, step) => spans.push({ step, start: t[step], end: t[step + 1] }));
  }
  return { spans, problem: null };
}

const BrowserOperationsPanel: React.FC = () => {
  const { steps, operators, cycles: studyCycles, addCycle } = useTimeStudy();
  const stepNames = useMemo(() => steps.map((s) => s.name), [steps]);
  const [videoUrl, setVideoUrl] = useState<string>();
  const [fileName, setFileName] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [download, setDownload] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0, msPerFrame: 0 });
  const [info, setInfo] = useState<EmbedderInfo | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [refs, setRefs] = useState<ReferenceCycle[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [operatorId, setOperatorId] = useState<number | undefined>(operators[0]?.id);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const embedderRef = useRef<Embedder | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const emptyRef = (): ReferenceCycle => ({ starts: steps.map(() => null), end: null });
  useEffect(() => { setRefs([emptyRef()]); setSegments([]); }, [steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { abortRef.current?.abort(); embedderRef.current?.dispose(); }, []);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const onFile = (file: File | null) => {
    abortRef.current?.abort();
    setError(null); setSamples([]); setSegments([]); setSent(0); setPhase("idle");
    setRefs([emptyRef()]);
    setFileName(file?.name ?? "");
    setVideoUrl(file ? URL.createObjectURL(file) : undefined);
  };

  const analyze = async () => {
    if (!videoUrl) return;
    setError(null); setSegments([]); setSent(0);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      setPhase("loading-model");
      embedderRef.current ??= new Embedder((_, p) => setDownload(Math.round(p)));
      setInfo(await embedderRef.current.init());
      setPhase("sampling");
      const result = await sampleVideo(videoUrl, embedderRef.current, {
        fps: FPS, signal: abort.signal, onProgress: setProgress,
      });
      setSamples(result);
      setPhase("ready");
    } catch (e) {
      setPhase(samples.length ? "ready" : "idle");
      if ((e as Error).name !== "AbortError") {
        setError(`No se pudo analizar el video: ${(e as Error).message}`);
        embedderRef.current?.dispose();
        embedderRef.current = null;
      }
    }
  };

  const mark = (ci: number, step: number | "end") => {
    const t = videoRef.current?.currentTime ?? 0;
    setRefs((rs) => rs.map((r, i) => {
      if (i !== ci) return r;
      if (step === "end") return { ...r, end: t };
      const starts = [...r.starts];
      starts[step] = t;
      return { ...r, starts };
    }));
  };

  const { spans, problem } = spansFrom(refs);
  const run = () => {
    setError(null); setSent(0);
    const r = recognize(samples, spans, steps.length, 1 / FPS);
    if (r.missing.length) {
      setError(`Estos pasos no tienen imágenes en la referencia: ${r.missing.map((s) => stepNames[s]).join(", ")}. Revisa las marcas.`);
      return;
    }
    setSegments(r.segments);
  };

  const recognized = useMemo(() => segmentsToCycles(segments, steps.length), [segments, steps.length]);
  const stats = useMemo(() => stepStats(segments, steps.length), [segments, steps.length]);
  const total = samples.length ? samples[samples.length - 1].t + 1 / FPS : 1;
  const handsShare = samples.length ? samples.filter((s) => s.hands).length / samples.length : 0;

  const sendToStudy = () => {
    const op = operators.find((o) => o.id === operatorId) ?? operators[0];
    if (!op) { setError("Agrega primero un operario en Configuración de pasos."); return; }
    const already = studyCycles.filter((c) => c.operatorId === op.id).length;
    const now = Date.now();
    recognized.forEach((c, i) => {
      const record: CycleRecord = {
        id: `vision-ops-${now}-${i}`,
        operatorId: op.id,
        operatorName: op.name,
        cycleNumber: already + i + 1,
        duration: Math.round(c.duration * 100) / 100,
        steps: c.steps.map((s) => ({
          stepNumber: steps[s.step].number, stepName: steps[s.step].name,
          duration: Math.round(s.duration * 100) / 100, timestamp: new Date(now),
        })),
        omittedSteps: c.omitted.map((s) => steps[s].number),
        timestamp: new Date(now),
        qualityPass: true,
        defects: [],
        notes: `Reconocido en el navegador desde «${fileName}» (${fmt(c.start)}–${fmt(c.end)})${c.needsReview ? " · revisar" : ""}`,
        stepsSource: "vision",
      };
      addCycle(record);
    });
    setSent(recognized.length);
  };

  const downloadCsv = () => {
    const blob = new Blob([segmentsToCsv(segments, stepNames)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName.replace(/\.[^.]+$/, "") || "video"}-operaciones.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const busy = phase === "loading-model" || phase === "sampling";

  return (
    <section className="glass-card p-4 space-y-4" aria-label="Operaciones en el navegador">
      <header className="flex flex-wrap items-center gap-2">
        <Sparkles className="w-4 h-4 text-primary" />
        <h3 className="font-semibold text-sm">Operaciones en el navegador</h3>
        <span className="text-[10px] uppercase tracking-wide rounded px-1.5 py-0.5 bg-amber-500/15 text-amber-600">Beta</span>
        <span className="text-xs text-muted-foreground">El video no sale de tu dispositivo · sin entrenar modelos</span>
      </header>

      <ol className="text-xs text-muted-foreground list-decimal ml-4 space-y-0.5">
        <li>Carga un video del puesto (mejor MP4, cámara fija, manos visibles).</li>
        <li>Analiza: la primera vez descarga el modelo de visión (unos 22–44 MB) y queda guardado.</li>
        <li>Marca dónde empieza cada paso en un ciclo de referencia.</li>
        <li>Reconoce: Kronos encuentra los demás ciclos y sus tiempos por paso.</li>
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        <label className="btn-secondary-glass flex items-center gap-2 cursor-pointer text-xs">
          <FileVideo className="w-4 h-4" /> Cargar video
          <input aria-label="Video para operaciones" type="file" accept="video/*" className="hidden"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
        </label>
        {fileName && <span className="text-xs text-muted-foreground">{fileName}</span>}
        <button className="btn-primary-glass text-xs flex items-center gap-1" onClick={() => void analyze()} disabled={!videoUrl || busy}>
          <Play className="w-3.5 h-3.5" /> Analizar video
        </button>
        {busy && (
          <button className="btn-secondary-glass text-xs flex items-center gap-1" onClick={() => abortRef.current?.abort()}>
            <X className="w-3.5 h-3.5" /> Cancelar
          </button>
        )}
      </div>

      {phase === "loading-model" && (
        <div className="text-xs" role="status">
          Preparando el modelo de visión… {download ? `${download} %` : ""}
          <div className="h-1.5 bg-muted rounded mt-1"><div className="h-1.5 bg-primary rounded" style={{ width: `${download}%` }} /></div>
        </div>
      )}
      {phase === "sampling" && (
        <div className="text-xs" role="status">
          Analizando {progress.done} de {progress.total} instantes · {Math.round(progress.msPerFrame)} ms por instante
          <div className="h-1.5 bg-muted rounded mt-1">
            <div className="h-1.5 bg-primary rounded" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
        </div>
      )}
      {info && (
        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
          <Cpu className="w-3.5 h-3.5" />
          {info.device === "webgpu" ? "Usando la GPU del dispositivo (WebGPU)" : "Usando el procesador (WASM): más lento"} · {info.dtype}
          {phase === "ready" && ` · manos visibles en el ${Math.round(handsShare * 100)} % del video`}
        </p>
      )}
      {phase === "ready" && handsShare < 0.5 && (
        <p className="text-[11px] text-amber-600">
          <AlertTriangle className="inline w-3.5 h-3.5 mr-1" />
          {handsShare === 0
            ? "No se detectaron manos: se usó el cuadro completo, que es menos preciso."
            : "Las manos se ven en menos de la mitad del video: graba más cerca o de frente al puesto."}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-500"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />{error}</p>}

      {videoUrl && <video ref={videoRef} src={videoUrl} controls playsInline className="w-full max-h-72 rounded bg-black" />}

      {phase === "ready" && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold">Ciclo de referencia</h4>
          <p className="text-[11px] text-muted-foreground">
            Pon el video en el instante en que empieza cada paso y pulsa «Marcar». Al final, marca el fin del ciclo.
            Más de un ciclo de referencia ayuda cuando el método varía.
          </p>
          {refs.map((r, ci) => (
            <div key={ci} className="border border-border/40 rounded p-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span>Referencia {ci + 1}</span>
                {refs.length > 1 && (
                  <button className="text-muted-foreground hover:text-foreground" aria-label={`Quitar referencia ${ci + 1}`}
                    onClick={() => setRefs((rs) => rs.filter((_, i) => i !== ci))}><X className="w-3.5 h-3.5" /></button>
                )}
              </div>
              {steps.map((s, si) => (
                <div key={s.number} className="flex items-center gap-2 text-xs">
                  <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: color(si) }} />
                  <span className="flex-1 truncate">{s.emoji} {s.name}</span>
                  <span className="tabular-nums text-muted-foreground w-14 text-right">{r.starts[si] === null ? "—" : fmt(r.starts[si]!)}</span>
                  <button className="btn-secondary-glass text-[11px] px-2 py-0.5" onClick={() => mark(ci, si)}>Marcar</button>
                </div>
              ))}
              <div className="flex items-center gap-2 text-xs">
                <Flag className="w-3 h-3" />
                <span className="flex-1">Fin del ciclo</span>
                <span className="tabular-nums text-muted-foreground w-14 text-right">{r.end === null ? "—" : fmt(r.end)}</span>
                <button className="btn-secondary-glass text-[11px] px-2 py-0.5" onClick={() => mark(ci, "end")}>Marcar</button>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            {refs.length < 3 && (
              <button className="btn-secondary-glass text-xs" onClick={() => setRefs((rs) => [...rs, emptyRef()])}>Agregar otra referencia</button>
            )}
            <button className="btn-primary-glass text-xs" onClick={run} disabled={!!problem}>Reconocer ciclos</button>
            {problem && <span className="text-[11px] text-muted-foreground">{problem}</span>}
          </div>
        </div>
      )}

      {segments.length > 0 && (
        <div className="space-y-3">
          <div className="relative h-7 w-full rounded overflow-hidden flex" aria-label="Línea de tiempo de pasos">
            {segments.map((s, i) => (
              <button key={i} title={`${s.step === NO_STEP ? "Sin paso" : stepNames[s.step]} (${fmt(s.start)}–${fmt(s.end)})`}
                style={{ width: `${(s.duration / total) * 100}%`, background: color(s.step), opacity: s.needsReview ? 0.55 : 1 }}
                className="h-full border-r border-background/40"
                onClick={() => { if (videoRef.current) videoRef.current.currentTime = s.start; }} />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <div className="rounded border border-border/40 p-2"><div className="text-muted-foreground">Ciclos</div><div className="text-lg font-semibold">{recognized.length}</div></div>
            <div className="rounded border border-border/40 p-2">
              <div className="text-muted-foreground">Ciclo mediano</div>
              <div className="text-lg font-semibold">{recognized.length ? `${[...recognized].map((c) => c.duration).sort((a, b) => a - b)[Math.floor(recognized.length / 2)].toFixed(1)} s` : "—"}</div>
            </div>
            <div className="rounded border border-border/40 p-2"><div className="text-muted-foreground">Para revisar</div><div className="text-lg font-semibold">{recognized.filter((c) => c.needsReview).length}</div></div>
          </div>

          <table className="w-full text-xs">
            <thead><tr className="text-left text-muted-foreground"><th>Paso</th><th>Veces</th><th>Mediana</th><th>Media</th></tr></thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.step} className="border-t border-border/40">
                  <td><span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5" style={{ background: color(s.step) }} />{stepNames[s.step]}</td>
                  <td>{s.count}</td><td>{s.count ? `${s.median.toFixed(1)} s` : "—"}</td><td>{s.count ? `${s.mean.toFixed(1)} s` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-wrap items-center gap-3">
            {operators.length > 0 && (
              <select aria-label="Operario" className="bg-transparent border rounded px-2 py-1 text-xs"
                value={operatorId ?? operators[0].id} onChange={(e) => setOperatorId(Number(e.target.value))}>
                {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
            <button className="btn-primary-glass text-xs flex items-center gap-1" onClick={sendToStudy} disabled={!recognized.length || sent > 0}>
              <Send className="w-3.5 h-3.5" /> Enviar {recognized.length} ciclos al estudio
            </button>
            <button className="btn-secondary-glass text-xs flex items-center gap-1" onClick={downloadCsv}>
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            {sent > 0 && <span className="text-xs text-emerald-600" role="status">{sent} ciclos agregados al estudio de tiempos.</span>}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Beta: valida los tiempos contra el cronómetro antes de usarlos para decisiones. Los tramos en gris son «sin paso»
            (pausas u otras tareas) y los tramos tenues necesitan revisión.
          </p>
        </div>
      )}
    </section>
  );
};

export default BrowserOperationsPanel;
