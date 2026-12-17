/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Tablero de revisión: lo que Kronos reconoció solo en cada video. Los tramos dudosos van rayados en
// ámbar; un clic en uno abre las opciones y otro clic lo corrige. Lo confirmado nunca se recalcula.
import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCheck, CheckCircle2, GraduationCap, ScanEye, Sparkles } from "lucide-react";
import { NO_STEP, countCycles, stepStats, type Segment } from "@/lib/browserOps/operationMemory";
import { confirmAll, correctSegment, reviewSummary, stepLabel, type Teaching } from "@/lib/visionAuto";
import type { LabVideo } from "@/lib/visionLibrary";

const PALETTE = ["#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#ec4899", "#84cc16", "#f97316", "#6366f1"];
const stepColor = (step: number) => (step === NO_STEP ? "#475569" : PALETTE[step % PALETTE.length]);
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(0).padStart(2, "0")}`;
const ORIGIN: Record<string, { label: string; cls: string }> = {
  auto: { label: "Propuesto por Kronos", cls: "bg-primary/15 text-primary" },
  enseñado: { label: "Video maestro", cls: "bg-violet-500/15 text-violet-300" },
  corregido: { label: "Revisado por ti", cls: "bg-emerald-500/15 text-emerald-400" },
};

type Props = {
  videos: LabVideo[];
  teaching: Teaching | null;
  onSave: (v: LabVideo, segments: Segment[]) => void;
  onOpen: (v: LabVideo) => void;
};

const VideoReview: React.FC<{ v: LabVideo; onSave: Props["onSave"]; onOpen: Props["onOpen"] }> = ({ v, onSave, onOpen }) => {
  const rec = v.recognition!;
  const [picked, setPicked] = useState<number | null>(null);
  const total = Math.max(rec.segments.at(-1)?.end ?? 0, v.duration, 1);
  const summary = reviewSummary(rec.segments);
  const stats = useMemo(() => stepStats(rec.segments, rec.stepNames.length), [rec]);
  const cycles = countCycles(rec.segments);
  const origin = ORIGIN[rec.origin];
  const fix = (step: number) => { if (picked == null) return; onSave(v, correctSegment(rec.segments, picked, step)); setPicked(null); };

  return (
    <article className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-foreground truncate max-w-[18rem]" title={v.name}>{v.name}</p>
        <span className={`text-[10px] px-2 py-0.5 rounded-full ${origin.cls}`}>{origin.label}</span>
        {summary.count > 0 ? (
          <span className="text-[11px] text-amber-400 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" />
            {summary.count} tramo(s) por revisar · {Math.round(summary.share * 100)} % del tiempo</span>
        ) : (
          <span className="text-[11px] text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Todo confirmado</span>
        )}
        <div className="ml-auto flex gap-2">
          {summary.count > 0 && (
            <button onClick={() => onSave(v, confirmAll(rec.segments))} className="btn-secondary-glass text-xs flex items-center gap-1"><CheckCheck className="w-3.5 h-3.5" /> Confirmar todo</button>
          )}
          <button onClick={() => onOpen(v)} className="btn-secondary-glass text-xs flex items-center gap-1"><ScanEye className="w-3.5 h-3.5" /> Ver video</button>
        </div>
      </div>

      <div className="relative h-8 w-full rounded-md overflow-hidden bg-white/[0.04]" role="group" aria-label={`Operaciones de ${v.name}`}>
        {rec.segments.map((s, i) => (
          <button key={i} onClick={() => setPicked(picked === i ? null : i)}
            title={`${stepLabel(s.step, rec.stepNames)} · ${fmt(s.start)}–${fmt(s.end)}${s.needsReview ? " · revisar" : ""}`}
            aria-label={`${stepLabel(s.step, rec.stepNames)} de ${fmt(s.start)} a ${fmt(s.end)}${s.needsReview ? ", por revisar" : ""}`}
            className={`absolute top-0 h-full border-r border-background/50 transition-opacity ${picked === i ? "ring-2 ring-white z-10" : ""}`}
            style={{
              left: `${(s.start / total) * 100}%`, width: `${(s.duration / total) * 100}%`, background: stepColor(s.step),
              backgroundImage: s.needsReview ? "repeating-linear-gradient(45deg, rgba(251,191,36,.85) 0 4px, transparent 4px 8px)" : undefined,
            }} />
        ))}
      </div>

      {picked != null && rec.segments[picked] && (
        <div className="rounded-lg border border-primary/30 bg-primary/[0.05] p-2.5 space-y-2">
          <p className="text-xs">
            Tramo {fmt(rec.segments[picked].start)}–{fmt(rec.segments[picked].end)}: Kronos dice <b>{stepLabel(rec.segments[picked].step, rec.stepNames)}</b>
            {" "}({Math.round(rec.segments[picked].confidence * 100)} % de parecido). ¿Qué operación es?
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[...rec.stepNames.map((n, i) => ({ i, n })), { i: NO_STEP, n: "Sin paso / pausa" }].map(({ i, n }) => (
              <button key={i} onClick={() => fix(i)} className="text-xs rounded-md px-2.5 py-1 border border-white/15 hover:border-primary flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: stepColor(i) }} />{n}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span><b className="text-foreground">{cycles}</b> ciclo(s)</span>
        {stats.map((st) => (
          <span key={st.step} className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-sm" style={{ background: stepColor(st.step) }} />
            {rec.stepNames[st.step]}: <b className="text-foreground tabular-nums">{st.count ? `${st.median.toFixed(1)} s` : "—"}</b>
          </span>
        ))}
      </div>
    </article>
  );
};

const ReviewBoard: React.FC<Props> = ({ videos, teaching, onSave, onOpen }) => {
  const recognized = videos.filter((v) => v.recognition);
  const pending = videos.filter((v) => !v.recognition && v.id !== teaching?.videoId).length;

  if (!teaching) {
    return (
      <section className="glass-card p-4 flex gap-3 items-start border border-violet-500/25">
        <GraduationCap className="w-5 h-5 text-violet-300 shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <p className="font-semibold text-foreground">Enseña los pasos una sola vez</p>
          <p className="text-muted-foreground">
            Abajo, abre uno de tus videos, pulsa «Preparar el video», escribe los pasos y marca dónde empieza cada uno en <b>un</b> ciclo.
            Desde ahí, Kronos reconoce solo las operaciones de todos tus videos (los que ya subiste y los que subas después).
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="glass-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="w-4 h-4 text-primary" />
        <h3 className="font-display font-bold text-sm text-foreground">Revisión automática</h3>
        <span className="text-[11px] text-muted-foreground">
          Pasos enseñados: {teaching.stepNames.join(" → ")}{pending ? ` · ${pending} video(s) esperando` : ""}
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Los tramos <span className="text-amber-400">rayados</span> son dudosos: haz clic en uno y elige la operación correcta. Lo que confirmas no se vuelve a calcular.
      </p>
      {recognized.length ? (
        <div className="space-y-3">{recognized.map((v) => <VideoReview key={v.id} v={v} onSave={onSave} onOpen={onOpen} />)}</div>
      ) : (
        <p className="text-xs text-muted-foreground">Aún no hay videos reconocidos: sube videos en «Subir videos» y aparecerán aquí al terminar de analizarse.</p>
      )}
    </section>
  );
};

export default ReviewBoard;
