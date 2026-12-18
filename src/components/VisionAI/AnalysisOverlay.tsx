/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Lo que hace el modelo, dibujado sobre el video:
// - LiveAnalysis: mientras analiza, el cuadro que está mirando, la zona que recorta, las manos que
//   encuentra, las etapas y cuánto falta.
// - PlaybackOverlay: con el resultado, al reproducir, capas activables encima del propio video:
//   Observar (manos, cuerpo completo, estela del movimiento y zona analizada), Entender (paso
//   actual y línea de pasos), Verificar (pasos saltados, fuera de orden o dudosos) y Optimizar
//   (cronómetro del ciclo, tiempo por paso, distancia y velocidad de las manos, mapa de calor).
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Eye, Gauge, Loader2, ScanSearch, ShieldCheck } from "lucide-react";
import type { SampleFrame } from "@/lib/browserOps/videoSampler";
import type { LayerId, Layers } from "./useLayers";
import { AssemblyDiagram } from "./AssemblyDiagram";
import { assemblyAt, assemblyProgress, type Product } from "@/lib/assembly";
import {
  clock, cycleAt, cyclesOf, etaSeconds, operationCounter, poseAt, spanIndexAt, stepTotalsUntil, verifyAlerts,
  type OverlayAlert, type OverlaySpan, type PoseLike,
} from "@/lib/visionOverlay";
import {
  distanceBetween, fmtDistance, heatGrid, legs, motionUntil, shoulderWidth, trailAt, wristTrack, type Hand, type MotionSample,
} from "@/lib/motion";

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

// ───────────────────────────── Capas al reproducir ─────────────────────────────

/** Las capas agrupadas por lo que hace KRONOS: observar, entender, verificar y optimizar. */
const LAYER_GROUPS: { title: string; icon: React.ElementType; layers: { id: LayerId; label: string }[] }[] = [
  { title: "Observar", icon: Eye, layers: [{ id: "hands", label: "Manos" }, { id: "body", label: "Cuerpo" }, { id: "trails", label: "Trayectoria" }, { id: "zone", label: "Zona analizada" }] },
  { title: "Entender", icon: ScanSearch, layers: [{ id: "step", label: "Paso actual" }, { id: "structure", label: "Estructura" }, { id: "timeline", label: "Línea de pasos" }] },
  { title: "Verificar", icon: ShieldCheck, layers: [{ id: "alerts", label: "Alertas" }] },
  { title: "Optimizar", icon: Gauge, layers: [{ id: "cycle", label: "Ciclo" }, { id: "totals", label: "Tiempo por paso" }, { id: "motion", label: "Movimiento" }, { id: "heat", label: "Mapa de calor" }] },
];

/** Interruptores de las capas, debajo del video. */
export const LayerToggles: React.FC<{ layers: Layers; toggle: (id: LayerId) => void; setAll: (on: boolean) => void; alerts?: number }> = ({ layers, toggle, setAll, alerts }) => {
  const anyOn = Object.values(layers).some(Boolean);
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-2 space-y-1.5" role="group" aria-label="Capas sobre el video">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-foreground">Capas sobre el video</p>
        <button className="text-[11px] text-primary hover:underline" onClick={() => setAll(!anyOn)}>{anyOn ? "Ocultar todas" : "Mostrar todas"}</button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {LAYER_GROUPS.map((g) => (
          <div key={g.title} className="flex items-center gap-1.5">
            <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground"><g.icon className="w-3 h-3" />{g.title}</span>
            {g.layers.map((l) => (
              <button key={l.id} aria-pressed={layers[l.id]} onClick={() => toggle(l.id)}
                className={`text-[11px] rounded-full px-2 py-0.5 border transition-colors ${layers[l.id] ? "border-primary bg-primary/15 text-foreground" : "border-white/10 text-muted-foreground hover:text-foreground"}`}>
                {l.label}{l.id === "alerts" && alerts ? ` (${alerts})` : ""}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

// Conexiones de los 21 puntos de la mano de MediaPipe.
const HAND_LINKS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
// Con codos y muñecas (modelo entrenado): codo izq.→muñeca izq., codo der.→muñeca der.
const ARM_LINKS: [number, number][] = [[0, 2], [1, 3]];
const TIPS = new Set([4, 8, 12, 16, 20]);
// Cuerpo de MediaPipe Pose: tronco, brazos, manos (meñique, índice, pulgar) y piernas.
const BODY_LINKS: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [23, 25], [25, 27], [27, 29], [27, 31], [24, 26], [26, 28], [28, 30], [28, 32],
];
/** Colores fijos por mano en todas las capas: izquierda cian, derecha rosa. */
const HAND_COLOR: Record<Hand, string> = { l: "#22d3ee", r: "#f472b6" };
const BODY_VIS = 0.5;

/** Mapa de calor ya pintado en un canvas pequeño (una celda = un píxel); se escala suave al dibujar. */
function heatCanvas(samples: MotionSample[]): HTMLCanvasElement | null {
  const g = heatGrid(samples);
  if (!g.max) return null;
  const c = document.createElement("canvas");
  c.width = g.cols; c.height = g.rows;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(g.cols, g.rows);
  for (let i = 0; i < g.cells.length; i++) {
    const v = Math.sqrt(g.cells[i] / g.max); // raíz: que se vean también las zonas poco usadas
    if (!v) continue;
    // De amarillo (poco) a rojo (mucho).
    img.data[i * 4] = 255; img.data[i * 4 + 1] = Math.round(220 * (1 - v)); img.data[i * 4 + 2] = 40;
    img.data[i * 4 + 3] = Math.round(70 + 150 * v);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

interface DrawExtras { trail: Record<Hand, { x: number; y: number }[]>; heat: HTMLCanvasElement | null; aspect: number }

/** Rectángulo donde el navegador pinta el video dentro de su caja (object-fit: contain). */
function contentRect(v: HTMLVideoElement) {
  const cw = v.clientWidth, ch = v.clientHeight;
  const vw = v.videoWidth || cw, vh = v.videoHeight || ch;
  const k = Math.min(cw / vw, ch / vh);
  return { x: (cw - vw * k) / 2, y: (ch - vh * k) / 2, w: vw * k, h: vh * k, cw, ch };
}

function drawPose(c: HTMLCanvasElement, v: HTMLVideoElement, pose: PoseLike | null, layers: Layers, accent: string, extras: DrawExtras) {
  const dpr = window.devicePixelRatio || 1;
  const r = contentRect(v);
  if (c.width !== Math.round(r.cw * dpr) || c.height !== Math.round(r.ch * dpr)) { c.width = Math.round(r.cw * dpr); c.height = Math.round(r.ch * dpr); }
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.cw, r.ch);
  const X = (x: number) => r.x + x * r.w, Y = (y: number) => r.y + y * r.h;
  if (layers.heat && extras.heat) {
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = 0.55; ctx.filter = "blur(6px)";
    ctx.drawImage(extras.heat, r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  if (layers.trails) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const h of ["l", "r"] as const) {
      const pts = extras.trail[h];
      // Segmentos cada vez más opacos y gruesos hacia el presente: se lee la dirección del gesto.
      for (let i = 1; i < pts.length; i++) {
        const a = i / pts.length;
        ctx.strokeStyle = HAND_COLOR[h]; ctx.globalAlpha = 0.15 + 0.75 * a; ctx.lineWidth = 1.5 + 3 * a;
        ctx.beginPath();
        ctx.moveTo(X(pts[i - 1].x / extras.aspect), Y(pts[i - 1].y)); ctx.lineTo(X(pts[i].x / extras.aspect), Y(pts[i].y));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
  if (!pose) return;
  const hasHands = pose.points.some((p) => p.length > 0);
  if (layers.zone) {
    const { x, y, w, h } = pose.box;
    // Con manos: velo suave fuera de la zona, así se ve qué recibe el modelo. Sin manos: solo un
    // contorno tenue de la zona central, para no ensuciar la imagen la mayor parte del tiempo.
    if (hasHands) {
      ctx.fillStyle = "rgba(2,6,23,0.35)";
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.rect(X(x), Y(y), w * r.w, h * r.h); ctx.fill("evenodd");
    }
    const color = hasHands ? "#22c55e" : "rgba(245,158,11,0.55)";
    ctx.strokeStyle = color; ctx.lineWidth = hasHands ? 2 : 1.5;
    // Esquinas en vez de un marco completo: se lee como visor, no como un cuadro tapando el trabajo.
    const L = Math.min(w * r.w, h * r.h) * 0.18, x0 = X(x), y0 = Y(y), x1 = X(x + w), y1 = Y(y + h);
    ctx.beginPath();
    ctx.moveTo(x0, y0 + L); ctx.lineTo(x0, y0); ctx.lineTo(x0 + L, y0);
    ctx.moveTo(x1 - L, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + L);
    ctx.moveTo(x1, y1 - L); ctx.lineTo(x1, y1); ctx.lineTo(x1 - L, y1);
    ctx.moveTo(x0 + L, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - L);
    ctx.stroke();
    ctx.font = "600 11px ui-sans-serif, system-ui"; ctx.fillStyle = color;
    ctx.fillText(hasHands ? "zona analizada" : "sin manos: zona central", x0 + 4, y0 > r.y + 14 ? y0 - 5 : y0 + 14);
  }
  if (layers.body && pose.body) {
    const b = pose.body;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const [i, j] of BODY_LINKS) {
      if (b[i].v < BODY_VIS || b[j].v < BODY_VIS) continue;
      ctx.moveTo(X(b[i].x), Y(b[i].y)); ctx.lineTo(X(b[j].x), Y(b[j].y));
    }
    ctx.stroke();
    for (const [i, color] of [[11, "#fff"], [12, "#fff"], [13, HAND_COLOR.l], [14, HAND_COLOR.r], [15, HAND_COLOR.l], [16, HAND_COLOR.r], [23, "#fff"], [24, "#fff"]] as [number, string][]) {
      if (b[i].v < BODY_VIS) continue;
      ctx.beginPath(); ctx.arc(X(b[i].x), Y(b[i].y), i >= 15 && i <= 16 ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.stroke();
    }
    // Cabeza: un círculo en la nariz, del tamaño de los hombros.
    if (b[0].v >= BODY_VIS && b[11].v >= BODY_VIS && b[12].v >= BODY_VIS) {
      const rad = Math.hypot(X(b[11].x) - X(b[12].x), Y(b[11].y) - Y(b[12].y)) * 0.28;
      ctx.beginPath(); ctx.arc(X(b[0].x), Y(b[0].y), rad, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  if (layers.hands) {
    for (const hand of pose.points) {
      const links = hand.length === 21 ? HAND_LINKS : hand.length === 4 ? ARM_LINKS : [];
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 3;
      ctx.beginPath();
      for (const [a, b] of links) { ctx.moveTo(X(hand[a].x), Y(hand[a].y)); ctx.lineTo(X(hand[b].x), Y(hand[b].y)); }
      ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
      hand.forEach((p, i) => {
        ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), TIPS.has(i) ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = TIPS.has(i) ? accent : "#ffffff"; ctx.fill();
      });
    }
  }
}

/** Instante actual del video, a ritmo de pantalla mientras se reproduce. */
function useVideoTime(video: HTMLVideoElement | null): number {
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
  return t;
}

const ALERT_SHOW_S = 3;
const ALERT_STYLE: Record<OverlayAlert["kind"], { bg: string; mark: string }> = {
  skip: { bg: "bg-red-600/90", mark: "#ef4444" },
  order: { bg: "bg-orange-500/90", mark: "#f97316" },
  review: { bg: "bg-amber-400/90 text-black", mark: "#fbbf24" },
};

/** Capas encima del video al reproducir el resultado. */
export const PlaybackOverlay: React.FC<{
  video: HTMLVideoElement | null; spans: OverlaySpan[]; total: number; colorOf: (k: string) => string;
  samples?: { t: number; pose?: PoseLike }[]; order: string[]; layers: Layers; alerts: OverlayAlert[];
  /** Producto que se ensambla, para la capa de estructura. */
  product?: Product | null;
}> = ({ video, spans, total, colorOf, samples = [], order, layers, alerts, product }) => {
  const t = useVideoTime(video);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const i = spanIndexAt(spans, t);
  const cur = i >= 0 ? spans[i] : null;
  const step = cur && cur.label !== "NA" ? cur : null;
  const accent = step ? colorOf(step.label) : "#38bdf8";
  const showPose = layers.hands || layers.body || layers.zone || layers.trails || layers.heat;
  const pose = useMemo(() => (showPose ? poseAt(samples, t) : null), [samples, t, showPose]);

  // Movimiento: trayectoria de las muñecas (del cuerpo), distancias en cm y zonas de trabajo.
  const [aspect, setAspect] = useState(16 / 9);
  useEffect(() => {
    if (!video) return;
    const read = () => { if (video.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight); };
    read(); video.addEventListener("loadedmetadata", read);
    return () => video.removeEventListener("loadedmetadata", read);
  }, [video]);
  const track = useMemo(() => wristTrack(samples as MotionSample[], aspect), [samples, aspect]);
  const unit = useMemo(() => shoulderWidth(samples as MotionSample[], aspect), [samples, aspect]);
  const allLegs = useMemo(() => (unit ? legs(track, unit) : []), [track, unit]);
  const heat = useMemo(() => (layers.heat ? heatCanvas(samples as MotionSample[]) : null), [samples, layers.heat]);
  const trail = useMemo(() => (layers.trails ? trailAt(track, t, 2) : { l: [], r: [] }), [track, t, layers.trails]);
  const extras = useMemo<DrawExtras>(() => ({ trail, heat, aspect }), [trail, heat, aspect]);

  useEffect(() => {
    const c = canvasRef.current;
    if (c && video) drawPose(c, video, pose, layers, accent, extras);
  }, [pose, layers, accent, video, extras]);
  // Al cambiar el tamaño de la ventana, redibujar con la nueva escala.
  useEffect(() => {
    if (!video) return;
    const ro = new ResizeObserver(() => { if (canvasRef.current) drawPose(canvasRef.current, video, poseAt(samples, video.currentTime), layers, accent, extras); });
    ro.observe(video);
    return () => ro.disconnect();
  }, [video, samples, layers, accent, extras]);
  const motion = useMemo(() => (allLegs.length ? motionUntil(allLegs, t) : null), [allLegs, t]);
  const assembly = useMemo(() => (product && layers.structure ? assemblyAt(product, spans, t) : null), [product, spans, t, layers.structure]);
  const stepCm = step && allLegs.length ? distanceBetween(allLegs, step.start, Math.min(t, step.end)) : null;

  const totals = useMemo(() => stepTotalsUntil(spans, t), [spans, t]);
  const max = useMemo(() => Math.max(1, ...stepTotalsUntil(spans).map((s) => s.seconds)), [spans]);
  const counter = operationCounter(spans, t);
  const cycles = useMemo(() => cyclesOf(spans, order), [spans, order]);
  const cycle = cycleAt(cycles, t);
  const closed = cycles.filter((c) => c.end <= t);
  const avg = closed.length ? closed.reduce((a, c) => a + c.end - c.start, 0) / closed.length : null;
  const cycleRunning = cycle && t <= cycle.end;
  const elapsed = cycle ? Math.min(t, cycle.end) - cycle.start : 0;
  const doneInCycle = new Set(cycle ? spans.filter((s) => s.label !== "NA" && s.start >= cycle.start && s.start <= t && s.start < cycle.end).map((s) => s.label) : []);
  const skippedInCycle = new Set(alerts.filter((a) => a.kind === "skip" && cycle && a.t >= cycle.start && a.t < cycle.end && a.t <= t)
    .flatMap((a) => a.labels));
  const live = alerts.filter((a) => t >= a.t && t < a.t + ALERT_SHOW_S).slice(-2);

  return (
    <div className="pointer-events-none absolute inset-0 text-white" aria-live="polite">
      {showPose && <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden />}

      {layers.step && (
        <div className="absolute top-2 left-2 max-w-[55%] rounded-lg bg-black/70 px-2.5 py-1.5 backdrop-blur-sm">
          <p className="text-[9px] uppercase tracking-wide text-white/60">Entender · paso actual</p>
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
      )}

      {layers.cycle && (
        <div className="absolute top-2 right-2 rounded-lg bg-black/70 px-2.5 py-1.5 text-right backdrop-blur-sm">
          <p className="text-[9px] uppercase tracking-wide text-white/60">Optimizar · ciclo</p>
          {cycle ? (
            <>
              <p className="text-lg leading-tight font-mono font-bold tabular-nums">{clock(elapsed)}</p>
              <p className="text-[10px] text-white/70">ciclo {cycle.index} de {cycles.length}{cycleRunning ? "" : " · terminado"}{avg != null ? ` · prom. ${clock(avg)}` : ""}</p>
              {order.length > 0 && (
                <div className="mt-1 flex justify-end gap-0.5" aria-label="Pasos del ciclo">
                  {order.map((l) => {
                    const skipped = skippedInCycle.has(l), done = doneInCycle.has(l);
                    return <span key={l} title={spans.find((s) => s.label === l)?.es ?? l}
                      className={`h-1.5 w-3 rounded-sm ${skipped ? "bg-red-500" : ""} ${step?.label === l ? "ring-1 ring-white" : ""}`}
                      style={skipped ? undefined : { background: done ? colorOf(l) : "rgba(255,255,255,0.18)" }} />;
                  })}
                </div>
              )}
            </>
          ) : <p className="text-xs text-white/70">esperando el primer paso</p>}
          <p className="mt-0.5 text-[10px] text-white/70">operación <span className="font-mono">{counter.done}/{counter.total}</span></p>
        </div>
      )}

      {product && assembly && (
        <div className={`absolute right-2 w-40 rounded-lg bg-black/70 p-2 backdrop-blur-sm ${layers.cycle ? "top-[8.25rem]" : "top-2"}`}>
          <div className="flex items-baseline justify-between">
            <p className="text-[9px] uppercase tracking-wide text-white/60">Estructura</p>
            <p className="text-[10px] font-mono">{Math.round(assemblyProgress(assembly) * 100)} %</p>
          </div>
          <AssemblyDiagram product={product} state={assembly} className="w-full h-auto my-1 max-h-20" />
          {(() => {
            // Una línea: la parte que se está montando, o la siguiente que falta.
            const cur = assembly.find((p) => p.active) ?? assembly.find((p) => !p.base && p.done < p.total);
            return <p className="text-[10px] truncate">{cur ? <>{cur.active ? "montando" : "falta"} <b>{cur.nombre}</b> {cur.done}/{cur.total}</> : "ensamble completo"}</p>;
          })()}
        </div>
      )}

      {layers.alerts && live.length > 0 && (
        <div className="absolute top-[38%] left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-max max-w-[80%]" role="alert">
          {live.map((a) => (
            <div key={`${a.kind}-${a.t}`} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-lg animate-in fade-in zoom-in-95 ${ALERT_STYLE[a.kind].bg}`}>
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {a.message}
            </div>
          ))}
        </div>
      )}

      {layers.motion && (
        <div className="absolute bottom-24 left-2 w-48 rounded-lg bg-black/70 p-2 backdrop-blur-sm">
          <p className="text-[9px] uppercase tracking-wide text-white/60 flex items-center gap-1"><Activity className="w-3 h-3" /> Movimiento de las manos</p>
          {motion ? (
            <>
              <div className="mt-1 grid grid-cols-2 gap-x-2 text-[10px]">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: HAND_COLOR.l }} />izq.</span>
                <span className="font-mono text-right">{fmtDistance(motion.left)}</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: HAND_COLOR.r }} />der.</span>
                <span className="font-mono text-right">{fmtDistance(motion.right)}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between text-[10px]">
                <span className="text-white/70">ahora</span>
                <span className="font-mono font-bold text-sm">{Math.round(motion.speed)} <span className="text-[10px] font-normal">cm/s</span></span>
              </div>
              <div className="mt-0.5 h-1 rounded bg-white/15" title="Tiempo en movimiento">
                <div className="h-1 rounded bg-emerald-400" style={{ width: `${Math.round(motion.moving * 100)}%` }} />
              </div>
              <p className="text-[10px] text-white/70">en movimiento {Math.round(motion.moving * 100)} % del tiempo</p>
              {stepCm != null && step && <p className="text-[10px] text-white/70 truncate">en este paso: <span className="font-mono text-white">{fmtDistance(stepCm)}</span></p>}
            </>
          ) : <p className="mt-1 text-[10px] text-white/70">sin cuerpo detectado: no se puede medir</p>}
        </div>
      )}

      {layers.totals && totals.length > 0 && (
        <div className="absolute bottom-24 right-2 w-44 rounded-lg bg-black/70 p-2 space-y-1 backdrop-blur-sm">
          <p className="text-[9px] uppercase tracking-wide text-white/60">Tiempo por paso</p>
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

      {layers.timeline && (
        <div className="absolute bottom-14 left-2 right-2">
          <div className="relative h-3 rounded overflow-hidden bg-white/10 ring-1 ring-black/40">
            {spans.map((s, k) => (
              <div key={k} className="absolute top-0 h-full" style={{ left: `${(s.start / total) * 100}%`, width: `${((s.end - s.start) / total) * 100}%`, background: colorOf(s.label), opacity: s.needsReview ? 0.5 : 0.95 }} />
            ))}
            {cycles.slice(1).map((c) => <div key={c.index} className="absolute top-0 h-full w-px bg-white/80" style={{ left: `${(c.start / total) * 100}%` }} />)}
          </div>
          {layers.alerts && alerts.map((a) => (
            <span key={`${a.kind}-${a.t}`} className="absolute -top-2.5 -translate-x-1/2 text-[9px] leading-none" style={{ left: `${(a.t / total) * 100}%`, color: ALERT_STYLE[a.kind].mark }}>▼</span>
          ))}
          <div className="absolute -top-1 h-5 w-0.5 bg-white shadow" style={{ left: `${(t / total) * 100}%` }} />
        </div>
      )}
    </div>
  );
};
