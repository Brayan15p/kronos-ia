/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Lo que hace el modelo, dibujado sobre el video:
// - LiveAnalysis: mientras analiza, el cuadro que está mirando, la zona que recorta, las manos que
//   encuentra, las etapas y cuánto falta.
// - PlaybackOverlay: con el resultado, al reproducir, el paso actual, su confianza, cuánto lleva,
//   el contador de operaciones y el tiempo acumulado por paso, encima del propio video.
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { SampleFrame } from "@/lib/browserOps/videoSampler";
import { clock, etaSeconds, operationCounter, spanIndexAt, stepTotalsUntil, type OverlaySpan } from "@/lib/visionOverlay";

export type StageId = "model" | "sampling" | "recognize" | "ready";
const STAGES: { id: StageId; label: string }[] = [
  { id: "model", label: "Cargar modelo" },
  { id: "sampling", label: "Manos y rasgos" },
  { id: "recognize", label: "Reconocer pasos" },
  { id: "ready", label: "Listo" },
];

/** Etapas del análisis, con la actual resaltada. */
export const StageBar: React.FC<{ stage: StageId; detail?: string }> = ({ stage, detail }) => {
  const at = STAGES.findIndex((s) => s.id === stage);
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-[11px]" aria-label="Etapas del análisis">
      {STAGES.map((s, i) => (
        <li key={s.id} aria-current={i === at ? "step" : undefined}
          className={`flex items-center gap-1 rounded-full px-2 py-0.5 border ${i < at ? "border-emerald-500/40 text-emerald-400" : i === at ? "border-primary bg-primary/15 text-foreground" : "border-white/10 text-muted-foreground"}`}>
          {i < at || (i === at && s.id === "ready") ? <CheckCircle2 className="w-3 h-3" /> : i === at ? <Loader2 className="w-3 h-3 animate-spin" /> : <span className="w-3 text-center">{i + 1}</span>}
          {s.label}
        </li>
      ))}
      {detail && <li className="text-muted-foreground ml-1">{detail}</li>}
    </ol>
  );
};

export interface LiveAnalysisHandle { draw: (f: SampleFrame) => void; reset: () => void }

/** Vista en vivo del análisis. El cuadro se pinta en un canvas sin pasar por el estado de React. */
export const LiveAnalysis = forwardRef<LiveAnalysisHandle, { done: number; total: number; msPerFrame: number; duration: number }>(
  ({ done, total, msPerFrame, duration }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stripRef = useRef<HTMLCanvasElement>(null);
    const [t, setT] = useState(0);
    const [hands, setHands] = useState(false);

    useImperativeHandle(ref, () => ({
      reset: () => {
        for (const c of [canvasRef.current, stripRef.current]) c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
        setT(0);
      },
      draw: (f) => {
        const c = canvasRef.current;
        if (c) {
          if (c.width !== f.frame.width || c.height !== f.frame.height) { c.width = f.frame.width; c.height = f.frame.height; }
          const ctx = c.getContext("2d")!;
          ctx.drawImage(f.frame, 0, 0);
          // Fuera de la zona recortada, más oscuro: así se ve qué recibe el modelo.
          ctx.fillStyle = "rgba(0,0,0,0.45)";
          const { x, y, size } = f.box;
          ctx.fillRect(0, 0, c.width, y); ctx.fillRect(0, y + size, c.width, c.height - y - size);
          ctx.fillRect(0, y, x, size); ctx.fillRect(x + size, y, c.width - x - size, size);
          ctx.strokeStyle = f.hands ? "#22c55e" : "#f59e0b"; ctx.lineWidth = 2; ctx.strokeRect(x, y, size, size);
          ctx.fillStyle = "#38bdf8";
          for (const p of f.points.flat()) { ctx.beginPath(); ctx.arc(p.x * c.width, p.y * c.height, 3, 0, Math.PI * 2); ctx.fill(); }
        }
        const s = stripRef.current;
        if (s && duration > 0) {
          const ctx = s.getContext("2d")!;
          const x0 = (f.t / duration) * s.width;
          ctx.fillStyle = f.hands ? "#22c55e" : "#64748b";
          ctx.fillRect(x0, 0, Math.max(1, s.width / Math.max(1, total)), s.height);
        }
        setT(f.t); setHands(f.hands);
      },
    }), [duration, total]);

    const eta = etaSeconds(done, total, msPerFrame);
    return (
      <div className="space-y-1.5">
        <div className="relative rounded overflow-hidden bg-black">
          <canvas ref={canvasRef} className="w-full max-h-80 object-contain block" aria-label="Cuadro que está analizando el modelo" />
          <div className="absolute top-2 left-2 flex flex-wrap gap-1.5 text-[11px] font-mono">
            <span className="rounded bg-black/70 px-2 py-0.5 text-white">{clock(t)} / {clock(duration)}</span>
            <span className={`rounded px-2 py-0.5 ${hands ? "bg-emerald-500/80 text-white" : "bg-amber-500/80 text-black"}`}>{hands ? "manos detectadas" : "sin manos: cuadro central"}</span>
          </div>
          <div className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-mono text-white">
            {done}/{total} cuadros{msPerFrame > 0 ? ` · ${Math.round(msPerFrame)} ms/cuadro` : ""}{eta != null ? ` · faltan ${clock(eta)}` : ""}
          </div>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground mb-0.5">Recorrido del video (verde: con manos)</p>
          <canvas ref={stripRef} width={600} height={8} className="w-full h-2 rounded bg-white/[0.04] block" />
        </div>
      </div>
    );
  },
);
LiveAnalysis.displayName = "LiveAnalysis";

/** Gráficas encima del video al reproducir el resultado. */
export const PlaybackOverlay: React.FC<{
  video: HTMLVideoElement | null; spans: OverlaySpan[]; total: number; colorOf: (k: string) => string;
}> = ({ video, spans, total, colorOf }) => {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!video) return;
    let raf = 0;
    const tick = () => { setT(video.currentTime); if (!video.paused) raf = requestAnimationFrame(tick); };
    const start = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    const once = () => setT(video.currentTime);
    video.addEventListener("play", start); video.addEventListener("seeked", once); video.addEventListener("timeupdate", once);
    once();
    if (!video.paused) start();
    return () => { cancelAnimationFrame(raf); video.removeEventListener("play", start); video.removeEventListener("seeked", once); video.removeEventListener("timeupdate", once); };
  }, [video]);

  const i = spanIndexAt(spans, t);
  const cur = i >= 0 ? spans[i] : null;
  const totals = useMemo(() => stepTotalsUntil(spans, t), [spans, t]);
  const max = Math.max(1, ...stepTotalsUntil(spans).map((s) => s.seconds));
  const counter = operationCounter(spans, t);
  const step = cur && cur.label !== "NA" ? cur : null;

  return (
    <div className="pointer-events-none absolute inset-0 text-white" aria-live="polite">
      <div className="absolute top-2 left-2 max-w-[60%] rounded-lg bg-black/70 px-2.5 py-1.5 backdrop-blur-sm">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: step ? colorOf(step.label) : "#475569" }} />
          <span className="truncate">{step ? step.es : "Sin paso"}</span>
          {step?.needsReview && <span className="text-[10px] text-amber-400 font-normal">revisar</span>}
        </div>
        {step && (
          <>
            <p className="text-[10px] font-mono text-white/80">{(t - step.start).toFixed(1)} s de {(step.end - step.start).toFixed(1)} s</p>
            <div className="mt-1 h-1 w-32 rounded bg-white/20" title="Confianza">
              <div className="h-1 rounded" style={{ width: `${Math.round(step.confidence * 100)}%`, background: step.needsReview ? "#f59e0b" : "#22c55e" }} />
            </div>
            <p className="text-[10px] text-white/70">confianza {Math.round(step.confidence * 100)} %</p>
          </>
        )}
      </div>
      <div className="absolute top-2 right-2 rounded-lg bg-black/70 px-2.5 py-1.5 text-right backdrop-blur-sm">
        <p className="text-[10px] text-white/70">Operación</p>
        <p className="text-sm font-mono font-bold">{counter.done}/{counter.total}</p>
      </div>
      {totals.length > 0 && (
        <div className="absolute bottom-20 right-2 w-44 rounded-lg bg-black/70 p-2 space-y-1 backdrop-blur-sm">
          <p className="text-[10px] text-white/70">Tiempo acumulado por paso</p>
          {totals.slice(0, 6).map((s) => (
            <div key={s.label} className="text-[10px]">
              <div className="flex justify-between gap-1"><span className="truncate">{s.es}</span><span className="font-mono">{s.seconds.toFixed(1)} s</span></div>
              <div className="h-1 rounded bg-white/15">
                <div className="h-1 rounded" style={{ width: `${(s.seconds / max) * 100}%`, background: colorOf(s.label), outline: step?.label === s.label ? "1px solid white" : undefined }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="absolute bottom-16 left-2 right-2 h-1.5 rounded overflow-hidden bg-white/10">
        {spans.map((s, k) => (
          <div key={k} className="absolute top-0 h-full" style={{ left: `${(s.start / total) * 100}%`, width: `${((s.end - s.start) / total) * 100}%`, background: colorOf(s.label), opacity: s.needsReview ? 0.5 : 1 }} />
        ))}
        <div className="absolute top-[-2px] h-[10px] w-0.5 bg-white" style={{ left: `${(t / total) * 100}%` }} />
      </div>
    </div>
  );
};
