/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Probar el modelo: 1) qué se arma, 2) con qué modelo, 3) con qué video (cámara, archivo o el
// video de prueba de IKEA ASM), 4) qué operaciones reconoce y en qué orden. Todo corre en el
// dispositivo: el video no sale del navegador. No mide tiempos ni emociones ni postura.
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Camera, CheckCircle2, Circle, Cpu, Download, FileVideo, Film, Flag, Play, RotateCcw, ShieldCheck, Square, Trash2, Upload, X, FlaskConical,
} from "lucide-react";
import { useTimeStudy } from "@/context/TimeStudyContext";
import { Embedder, type EmbedderInfo } from "@/lib/browserOps/embedder";
import { sampleVideo, type SampleProgress } from "@/lib/browserOps/videoSampler";
import { LayerToggles, LiveAnalysis, PlaybackOverlay, StageBar, type LiveAnalysisHandle, type StageId } from "./AnalysisOverlay";
import { useLayers } from "./useLayers";
import { clock, expectedOrder, verifyAlerts } from "@/lib/visionOverlay";
import { distanceBetween, fmtDistance, legs as motionLegs, shoulderWidth, wristTrack } from "@/lib/motion";
import { recognize, NO_STEP, type Sample, type Segment, type TaughtSpan } from "@/lib/browserOps/operationMemory";
import { agreement, runTrainedModel, type LabeledSpan } from "@/lib/visionInference";
import {
  deleteModel, listStoredModels, modelsFor, parseModel, storeModel, type ModelOption, type TrainedModel,
} from "@/lib/visionModels";
import { FURNITURE } from "@/lib/visionTraining";
import { PRODUCTS, assemblyAt, type DemoVideo } from "@/lib/assembly";
import { AssemblyDiagram, PartsList } from "./AssemblyDiagram";
import { REF_FPS } from "@/lib/visionAuto";

const PALETTE = ["#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#ec4899", "#84cc16", "#f97316", "#6366f1", "#06b6d4", "#eab308"];
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** Pasos sugeridos para el modo por referencia (el usuario los edita). */
const SUGGESTED: Record<string, string[]> = {
  // Mismos nombres que las acciones de IKEA ASM (labels_es.py): así se comparan con la anotación.
  Lack_Side_Table: ["Tomar pata", "Enroscar pata (girar)", "Apretar pata", "Voltear mesa"],
  Lack_Coffee_Table: ["Tomar pata", "Enroscar pata (girar)", "Fijar repisa a la mesa", "Voltear mesa"],
  Lack_TV_Bench: ["Tomar repisa", "Fijar repisa a la mesa", "Enroscar pata (girar)", "Voltear mesa"],
  Kallax_Shelf_Drawer: ["Tomar panel lateral", "Alinear agujeros del panel lateral con espigas", "Deslizar fondo del cajón", "Fijar panel trasero del cajón"],
  silla: ["Tomar pata", "Fijar pata al asiento", "Fijar respaldo", "Apretar tornillos"],
};

type Source = "camera" | "file" | "demo";
type Truth = { split: string; source: string; segments: (LabeledSpan & { es: string })[] };
type Result = { spans: (LabeledSpan & { es: string; confidence: number; needsReview: boolean })[]; agreement?: number; /** Orden enseñado de los pasos, si se conoce. */ order?: string[] };

const Step: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <div className="space-y-2">
    <p className="text-xs font-semibold text-foreground flex items-center gap-2">
      <span className="w-5 h-5 rounded-full bg-primary/15 text-primary flex items-center justify-center text-[11px]">{n}</span>{title}
    </p>
    {children}
  </div>
);

const Timeline: React.FC<{ label: string; spans: { start: number; end: number; key: string; title: string; faded?: boolean }[]; total: number; colorOf: (k: string) => string; onSeek: (t: number) => void }> = ({ label, spans, total, colorOf, onSeek }) => (
  <div>
    <p className="text-[11px] text-muted-foreground mb-1">{label}</p>
    <div className="relative h-6 w-full rounded overflow-hidden bg-white/[0.04]">
      {spans.map((s, i) => (
        <button key={i} title={`${s.title} (${fmt(s.start)}–${fmt(s.end)})`} onClick={() => onSeek(s.start)}
          className="absolute top-0 h-full border-r border-background/40"
          style={{ left: `${(s.start / total) * 100}%`, width: `${((s.end - s.start) / total) * 100}%`, background: colorOf(s.key), opacity: s.faded ? 0.45 : 1 }} />
      ))}
    </div>
  </div>
);

/** Video elegido en la biblioteca del laboratorio. `url` es un blob URL que este panel libera al cambiarlo. */
export type LabSelection = { id: string; url: string; name: string; samples?: Sample[] };

type Props = {
  /** Video que llega desde la biblioteca; al cambiar, el panel lo abre listo para analizar. */
  selection?: LabSelection | null;
  /** Avisa el avance de un video de la biblioteca: ya analizado o con operaciones reconocidas. */
  onProgress?: (id: string, status: "analizado" | "reconocido") => void;
  /** Lleva a la pestaña donde se explica cómo entrenar un modelo propio. */
  onGoTrain?: () => void;
  /** El usuario marcó los pasos en un video de la biblioteca: con eso se reconocen los demás. */
  onTeach?: (videoId: string, stepNames: string[], spans: TaughtSpan[], segments: Segment[]) => void;
};

const VisionTestPanel: React.FC<Props> = ({ selection, onProgress, onGoTrain, onTeach }) => {
  const { steps: studySteps } = useTimeStudy();
  const [furniture, setFurniture] = useState("Lack_Side_Table");
  const [stored, setStored] = useState<TrainedModel[]>([]);
  const [modelId, setModelId] = useState<string | null>(null); // null = el mejor disponible (entrenado si hay)
  const [source, setSource] = useState<Source>("demo");
  const [videoUrl, setVideoUrl] = useState<string>();
  const [videoName, setVideoName] = useState("");
  const [truth, setTruth] = useState<Truth | null>(null);
  const [recording, setRecording] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [clip, setClip] = useState<Blob | null>(null);
  const [stepText, setStepText] = useState(SUGGESTED.Lack_Side_Table.join("\n"));
  const [marks, setMarks] = useState<(number | null)[]>([]);
  const [endMark, setEndMark] = useState<number | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [phase, setPhase] = useState<"idle" | "model" | "sampling" | "recognize" | "ready">("idle");
  const [progress, setProgress] = useState<SampleProgress>({ done: 0, total: 0, msPerFrame: 0 });
  const [layers, toggleLayer, setAllLayers] = useLayers();
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const liveRef = useRef<LiveAnalysisHandle>(null);
  const [download, setDownload] = useState(0);
  const [info, setInfo] = useState<EmbedderInfo | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const embedderRef = useRef<Embedder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const modelFileRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => modelsFor(furniture, stored), [furniture, stored]);
  const model: ModelOption = options.find((o) => o.id === modelId) ?? options[0];
  const stepNames = useMemo(() => stepText.split("\n").map((s) => s.trim()).filter(Boolean), [stepText]);
  const furnitureName = furniture === "otra" ? "Otra tarea" : FURNITURE.find((f) => f.id === furniture)?.nombre ?? furniture;

  useEffect(() => { listStoredModels().then(setStored).catch(() => setStored([])); }, []);
  useEffect(() => () => { abortRef.current?.abort(); embedderRef.current?.dispose(); streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (videoUrl?.startsWith("blob:")) URL.revokeObjectURL(videoUrl); }, [videoUrl]);
  useEffect(() => { setMarks(stepNames.map(() => null)); setEndMark(null); }, [stepNames.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetAnalysis = () => { abortRef.current?.abort(); setSamples([]); setResult(null); setPhase("idle"); setError(null); setEndMark(null); setMarks(stepNames.map(() => null)); };

  /** Abre el video de prueba del producto, con su anotación. false si ese producto aún no tiene. */
  const [demos, setDemos] = useState<Record<string, DemoVideo>>(() =>
    Object.fromEntries(Object.values(PRODUCTS).flatMap((p) => (p.demo ? [[p.id, p.demo]] : []))));
  // public/demo/index.json lista los videos de prueba que ya existen (los genera demo-videos.yml).
  useEffect(() => {
    fetch("/demo/index.json").then((r) => (r.ok ? r.json() : {})).then((idx: Record<string, DemoVideo>) => setDemos((d) => ({ ...d, ...idx }))).catch(() => undefined);
  }, []);
  const loadDemo = (id: string): boolean => {
    const d = demos[id];
    setTruth(null);
    if (!d) { setVideoUrl(undefined); setVideoName(""); return false; }
    setVideoUrl(d.video); setVideoName(d.nombre);
    fetch(d.truth).then((r) => r.json()).then((t: Truth) => setTruth({
      ...t, segments: t.segments.map((g) => ({ ...g, label: g.label === "NA" ? "NA" : g.es })),
    })).catch(() => setTruth(null));
    return true;
  };

  const chooseFurniture = (id: string, src: Source = source) => {
    setFurniture(id);
    setModelId(null);
    setStepText((SUGGESTED[id] ?? (studySteps.length ? studySteps.map((s) => s.name) : ["Paso 1", "Paso 2", "Paso 3"])).join("\n"));
    resetAnalysis();
    // Cada producto trae su propio video de prueba: al cambiar de producto, cambia el video.
    if (src === "demo") loadDemo(id);
  };

  const stopCamera = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; setCamOn(false); setRecording(false); };

  const chooseSource = async (s: Source) => {
    setSource(s); resetAnalysis(); setTruth(null); setClip(null);
    if (s !== "camera") stopCamera();
    if (s === "demo") {
      loadDemo(furniture);
    } else {
      setVideoUrl(undefined); setVideoName("");
    }
    if (s === "camera") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
        streamRef.current = stream; setCamOn(true);
        requestAnimationFrame(() => { if (camRef.current) { camRef.current.srcObject = stream; void camRef.current.play(); } });
      } catch {
        setError("No se pudo abrir la cámara. Revisa el permiso del navegador o usa «Subir video».");
      }
    }
  };
  useEffect(() => { if (!selection) void chooseSource("demo"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const hadSelection = useRef(false);
  // Video de la biblioteca: se abre como «Subir video», sin anotación de referencia.
  useEffect(() => {
    if (!selection) {
      if (hadSelection.current) { hadSelection.current = false; void chooseSource("demo"); }
      return;
    }
    hadSelection.current = true;
    stopCamera(); resetAnalysis(); setTruth(null); setClip(null);
    setSource("file"); setVideoUrl(selection.url); setVideoName(selection.name);
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // Avance del video de la biblioteca (solo si sigue siendo el que está abierto).
  const libId = source === "file" && selection && videoUrl === selection.url ? selection.id : null;
  useEffect(() => { if (libId && phase === "ready") onProgress?.(libId, "analizado"); }, [libId, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (libId && result) onProgress?.(libId, "reconocido"); }, [libId, result]); // eslint-disable-line react-hooks/exhaustive-deps

  const startRec = () => {
    if (!streamRef.current) return;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(streamRef.current, { mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm" });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: "video/webm" });
      setClip(blob); setVideoUrl(URL.createObjectURL(blob)); setVideoName(`Cámara ${new Date().toLocaleTimeString("es-CO")}`);
      stopCamera();
    };
    recRef.current = rec; rec.start(1000); setRecording(true); resetAnalysis();
  };

  const onVideoFile = (f: File | null) => {
    if (!f) return;
    resetAnalysis(); setVideoUrl(URL.createObjectURL(f)); setVideoName(f.name);
  };

  const onModelFile = async (f: File | null) => {
    if (!f) return;
    setError(null);
    try {
      const m = parseModel(await f.text());
      await storeModel(m);
      const all = await listStoredModels();
      setStored(all);
      if (!m.furniture.includes(furniture) && m.furniture[0]) setFurniture(m.furniture[0]);
      setModelId(m.id);
    } catch (e) {
      setError(`No se pudo cargar el modelo: ${(e as Error).message}`);
    }
  };

  const analyze = async () => {
    if (!videoUrl) return;
    setError(null); setResult(null);
    const abort = new AbortController(); abortRef.current = abort;
    // Video de la biblioteca ya recorrido en segundo plano: se reutilizan sus vectores.
    if (model.kind === "reference" && libId && selection?.samples?.length) {
      setSamples(selection.samples); setPhase("ready");
      return;
    }
    try {
      setPhase("model");
      embedderRef.current ??= new Embedder((_, p) => setDownload(Math.round(p)));
      setInfo(await embedderRef.current.init());
      setProgress({ done: 0, total: 0, msPerFrame: 0 }); liveRef.current?.reset();
      setPhase("sampling");
      const onFrame = (f: Parameters<LiveAnalysisHandle["draw"]>[0]) => liveRef.current?.draw(f);
      const trained = model.kind === "trained" ? model.model : null;
      const s = await sampleVideo(videoUrl, embedderRef.current, trained
        ? { fps: trained.features.fps, crop: "arms", pad: trained.features.pad, minSide: trained.features.min_side, direct: true, signal: abort.signal, onProgress: setProgress, onFrame }
        : { fps: REF_FPS, signal: abort.signal, onProgress: setProgress, onFrame });
      setSamples(s); setPhase(trained ? "recognize" : "ready");
      if (trained) {
        const duration = s.length ? s[s.length - 1].t + 1 / trained.features.fps : 0;
        const segs = await runTrainedModel(trained, s.map((x) => x.t), s.map((x) => x.vec), duration);
        const spans = segs.map((g) => {
          const c = trained.classes[g.cls];
          return { start: g.start, end: g.end, label: c.id === "NA" ? "NA" : c.es, es: c.es, confidence: g.confidence, needsReview: g.needsReview };
        });
        setResult({ spans, agreement: truth ? agreement(spans, truth.segments, duration) : undefined });
        setPhase("ready");
      }
    } catch (e) {
      setPhase("idle");
      if ((e as Error).name !== "AbortError") {
        setError(`No se pudo analizar: ${(e as Error).message}`);
        embedderRef.current?.dispose(); embedderRef.current = null;
      }
    }
  };

  const mark = (i: number | "end") => {
    const t = videoRef.current?.currentTime ?? 0;
    if (i === "end") setEndMark(t); else setMarks((m) => m.map((x, j) => (j === i ? t : x)));
  };

  const recognizeReference = () => {
    const all = [...marks, endMark];
    if (all.some((m) => m === null)) { setError("Marca el inicio de cada paso y el fin del ensamble."); return; }
    const t = all as number[];
    if (t.some((m, i) => i > 0 && m <= t[i - 1])) { setError("Las marcas deben ir en orden."); return; }
    setError(null);
    const taught: TaughtSpan[] = stepNames.map((_, i) => ({ step: i, start: t[i], end: t[i + 1] }));
    const r = recognize(samples, taught, stepNames.length, 1 / REF_FPS);
    if (r.missing.length) { setError(`Sin imágenes para: ${r.missing.map((i) => stepNames[i]).join(", ")}. Revisa las marcas.`); return; }
    const spans = r.segments.map((g) => ({
        start: g.start, end: g.end, label: g.step === NO_STEP ? "NA" : stepNames[g.step],
        es: g.step === NO_STEP ? "Sin paso" : stepNames[g.step], confidence: g.confidence, needsReview: g.needsReview,
    }));
    const duration = samples.length ? samples[samples.length - 1].t + 1 / REF_FPS : 0;
    setResult({ spans, agreement: truth && source === "demo" ? agreement(spans, truth.segments, duration) : undefined, order: [...stepNames] });
    if (libId) onTeach?.(libId, stepNames, taught, r.segments);
  };

  const colorOf = useMemo(() => {
    const keys = new Map<string, string>();
    return (k: string) => {
      if (k === "NA") return "#475569";
      if (!keys.has(k)) keys.set(k, PALETTE[keys.size % PALETTE.length]);
      return keys.get(k)!;
    };
  }, [result, truth]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = Math.max(videoRef.current?.duration && Number.isFinite(videoRef.current.duration) ? videoRef.current.duration : 0,
    samples.length ? samples[samples.length - 1].t + 0.25 : 0, truth?.segments.at(-1)?.end ?? 0, 1);
  const seek = (t: number) => { if (videoRef.current) videoRef.current.currentTime = t; };
  const order = result?.spans.filter((s) => s.label !== "NA" && s.end - s.start >= 1) ?? [];
  const busy = phase === "model" || phase === "sampling" || phase === "recognize";
  const stage: StageId | null = phase === "idle" ? null : result ? "ready" : phase === "ready" ? "recognize" : phase;
  const stageDetail = phase === "model" ? (download ? `descargando ${download} %` : "solo la primera vez")
    : phase === "ready" && !result && model.kind === "reference" ? "marca los pasos en el primer ensamble" : undefined;
  const videoDuration = videoEl && Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
  const playAll = () => { if (!videoEl) return; if (!Object.values(layers).some(Boolean)) setAllLayers(true); videoEl.currentTime = 0; void videoEl.play(); };
  const product = PRODUCTS[furniture] ?? null;
  const finalAssembly = useMemo(() => (product && result ? assemblyAt(product, result.spans, Infinity) : null), [product, result]);
  const stepOrder = useMemo(() => (result ? expectedOrder(result.spans, result.order) : []), [result]);
  const alerts = useMemo(() => {
    if (!result) return [];
    const es = new Map(result.spans.map((s) => [s.label, s.es]));
    return verifyAlerts(result.spans, stepOrder, (l) => es.get(l) ?? l);
  }, [result, stepOrder]);
  // Cuánto se mueven las manos en cada paso (cm de las dos manos, por vez que ocurre el paso).
  const motionBySteps = useMemo(() => {
    if (!result || !videoEl?.videoWidth) return null;
    const aspect = videoEl.videoWidth / videoEl.videoHeight;
    const unit = shoulderWidth(samples, aspect);
    if (!unit) return null;
    const all = motionLegs(wristTrack(samples, aspect), unit);
    const by = new Map<string, { es: string; cm: number; n: number }>();
    for (const s of result.spans) {
      if (s.label === "NA" || s.end - s.start < 0.5) continue;
      const cur = by.get(s.label) ?? { es: s.es, cm: 0, n: 0 };
      cur.cm += distanceBetween(all, s.start, s.end); cur.n += 1;
      by.set(s.label, cur);
    }
    return [...by.entries()].map(([label, v]) => ({ label, ...v })).sort((a, b) => b.cm / b.n - a.cm / a.n);
  }, [result, samples, videoEl]);
  const handsShare = samples.length ? samples.filter((s) => s.hands).length / samples.length : 0;

  return (
    <section className="glass-card p-4 space-y-5" aria-label="Probar el modelo">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-primary" />
        <h3 className="font-display font-bold text-sm text-foreground">Probar el modelo</h3>
        <span className="text-xs text-muted-foreground">· el video no sale de tu dispositivo</span>
      </div>

      <Step n={1} title="¿Qué vamos a ensamblar?">
        <div className="flex flex-wrap gap-2">
          {[...FURNITURE.map((f) => ({ id: f.id, nombre: f.nombre })), { id: "otra", nombre: "Otra tarea" }].map((f) => (
            <button key={f.id} onClick={() => chooseFurniture(f.id)} aria-pressed={furniture === f.id}
              className={`text-xs rounded-lg px-3 py-1.5 border ${furniture === f.id ? "border-primary bg-primary/15 text-foreground" : "border-white/10 text-muted-foreground hover:text-foreground"}`}>
              {f.nombre}
            </button>
          ))}
        </div>
      </Step>

      <Step n={2} title={`Modelo para «${furnitureName}»`}>
        <div className="space-y-1.5">
          {options.map((o) => (
            <label key={o.id} className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${model.id === o.id ? "border-primary bg-primary/5" : "border-white/10"}`}>
              <input type="radio" name="modelo" className="mt-0.5" checked={model.id === o.id} onChange={() => { setModelId(o.id); resetAnalysis(); }} />
              <span className="flex-1">
                <span className="text-xs font-semibold block">{o.nombre}</span>
                <span className="text-[11px] text-muted-foreground block">{o.descripcion}</span>
                {o.kind === "trained" && <span className="text-[11px] text-amber-500 block">{o.model.license}</span>}
              </span>
              {o.kind === "trained" && (
                <button aria-label={`Quitar ${o.nombre}`} className="text-muted-foreground hover:text-red-400"
                  onClick={(e) => { e.preventDefault(); void deleteModel(o.id).then(listStoredModels).then(setStored); }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => modelFileRef.current?.click()} className="btn-secondary-glass text-xs flex items-center gap-1"><Upload className="w-3.5 h-3.5" /> Cargar modelo entrenado</button>
          <input ref={modelFileRef} type="file" accept=".json,application/json" className="hidden" aria-label="Archivo de modelo"
            onChange={(e) => { void onModelFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          {!options.some((o) => o.kind === "trained") && (
            <span className="text-[11px] text-muted-foreground">
              Aún no hay un modelo entrenado para este mueble.
            </span>
          )}
        </div>
        {!options.some((o) => o.kind === "trained") && onGoTrain && (
          <button onClick={onGoTrain} className="text-[11px] text-primary hover:underline">
            ¿Quieres un modelo entrenado para este proceso? Mira cómo entrenarlo →
          </button>
        )}
      </Step>

      <Step n={3} title="Video">
        <div className="flex flex-wrap gap-2">
          {([["camera", Camera, "Cámara"], ["file", FileVideo, "Subir video"], ["demo", Film, "Video de prueba"]] as const).map(([id, Icon, label]) => (
            <button key={id} onClick={() => void chooseSource(id)} aria-pressed={source === id}
              className={`text-xs rounded-lg px-3 py-1.5 border flex items-center gap-1.5 ${source === id ? "border-primary bg-primary/15 text-foreground" : "border-white/10 text-muted-foreground hover:text-foreground"}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        {source === "camera" && !videoUrl && (
          <div className="space-y-2">
            <video ref={camRef} muted playsInline className="w-full max-h-72 rounded bg-black" />
            <div className="flex items-center gap-2">
              {!recording ? (
                <button disabled={!camOn} onClick={startRec} className="btn-primary-glass text-xs flex items-center gap-1"><Circle className="w-3.5 h-3.5 fill-red-500 text-red-500" /> Grabar ensamble</button>
              ) : (
                <button onClick={() => recRef.current?.stop()} className="btn-primary-glass text-xs flex items-center gap-1"><Square className="w-3.5 h-3.5" /> Detener</button>
              )}
              <span className="text-[11px] text-muted-foreground">
                {recording ? "Grabando… al detener, el clip se analiza como un video." : "Cámara fija, de frente a la mesa de trabajo, con brazos y manos a la vista."}
              </span>
            </div>
          </div>
        )}
        {source === "file" && !videoUrl && (
          <label className="btn-secondary-glass text-xs inline-flex items-center gap-1 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Elegir video (MP4 o WebM)
            <input type="file" accept="video/*" className="hidden" aria-label="Video para probar" onChange={(e) => onVideoFile(e.target.files?.[0] ?? null)} />
          </label>
        )}
        {source === "demo" && !demos[furniture] && (
          <p className="text-[11px] text-amber-500">
            <AlertTriangle className="inline w-3.5 h-3.5 mr-1" />Todavía no hay video de prueba para «{furnitureName}». Graba uno con la cámara o súbelo,
            o elige un producto con video: {Object.keys(demos).map((k) => PRODUCTS[k]?.nombre ?? k).join(", ")}.
          </p>
        )}
        {source === "demo" && truth && (
          <p className="text-[11px] text-muted-foreground">
            Ensamble real de «{furnitureName}» con sus {truth.segments.length} tramos anotados a mano. Es del split de <b>prueba</b>: ningún modelo lo vio al entrenar. {truth.source}.
          </p>
        )}
        {videoUrl && (
          <div className="space-y-2">
            <div className={`relative ${phase === "sampling" ? "hidden" : ""}`}>
              <video ref={(el) => { videoRef.current = el; setVideoEl(el); }} src={videoUrl} controls playsInline className={`block w-full rounded bg-black ${result ? "max-h-[28rem]" : "max-h-80"}`} />
              {result && <PlaybackOverlay video={videoEl} spans={result.spans} total={total} colorOf={colorOf} samples={samples} order={stepOrder} layers={layers} alerts={alerts} product={product} />}
            </div>
            {phase === "sampling" && <LiveAnalysis ref={liveRef} done={progress.done} total={progress.total} msPerFrame={progress.msPerFrame} duration={videoDuration} />}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">{videoName}</span>
              {clip && (
                <button className="btn-secondary-glass text-xs flex items-center gap-1" onClick={() => {
                  const a = document.createElement("a"); a.href = videoUrl; a.download = `ensamble-${furniture}-${Date.now()}.webm`; a.click();
                }}><Download className="w-3.5 h-3.5" /> Guardar clip</button>
              )}
              {result && (
                <button className="btn-primary-glass text-xs flex items-center gap-1" onClick={playAll}><RotateCcw className="w-3.5 h-3.5" /> Ver análisis completo</button>
              )}
              {source !== "demo" && (
                <button className="btn-secondary-glass text-xs flex items-center gap-1" onClick={() => void chooseSource(source)}><X className="w-3.5 h-3.5" /> Cambiar video</button>
              )}
            </div>
            {result && <LayerToggles layers={layers} toggle={toggleLayer} setAll={setAllLayers} alerts={alerts.length} />}
          </div>
        )}
      </Step>

      <Step n={4} title="Reconocer las operaciones">
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary-glass text-xs flex items-center gap-1" disabled={!videoUrl || busy} onClick={() => void analyze()}>
            <Play className="w-3.5 h-3.5" /> {model.kind === "trained" ? "Analizar con el modelo" : "Preparar el video"}
          </button>
          {busy && <button className="btn-secondary-glass text-xs" onClick={() => abortRef.current?.abort()}>Cancelar</button>}
          {info && <span className="text-[11px] text-muted-foreground flex items-center gap-1"><Cpu className="w-3.5 h-3.5" />{info.device === "webgpu" ? "GPU (WebGPU)" : "Procesador (WASM), más lento"}</span>}
        </div>
        {stage && <div role="status"><StageBar stage={stage} detail={stageDetail} /></div>}
        {phase === "ready" && handsShare < 0.5 && (
          <p className="text-[11px] text-amber-500"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />
            {model.kind === "trained" ? "La persona" : "Las manos"} se ve{handsShare === 0 ? " en ningún cuadro" : "n en menos de la mitad del video"}: se usó el cuadro completo, menos preciso.
          </p>
        )}

        {model.kind === "reference" && phase === "ready" && !result && (
          <div className="space-y-2 rounded-lg border border-white/10 p-3">
            <p className="text-[11px] text-muted-foreground">
              Escribe los pasos (uno por línea). Luego pon el video donde empieza cada paso en el primer ensamble y pulsa «Marcar».
            </p>
            <textarea aria-label="Pasos del ensamble" value={stepText} onChange={(e) => setStepText(e.target.value)} rows={Math.max(3, stepNames.length)}
              className="w-full bg-black/30 border border-white/10 rounded p-2 text-xs" />
            {stepNames.map((s, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <span className="w-3 h-3 rounded-sm" style={{ background: colorOf(s) }} />
                <span className="flex-1 truncate">{s}</span>
                <span className="tabular-nums text-muted-foreground w-14 text-right">{marks[i] == null ? "—" : fmt(marks[i]!)}</span>
                <button className="btn-secondary-glass text-[11px] px-2 py-0.5" onClick={() => mark(i)}>Marcar</button>
              </div>
            ))}
            <div className="flex items-center gap-2 text-xs">
              <Flag className="w-3 h-3" /><span className="flex-1">Fin del ensamble</span>
              <span className="tabular-nums text-muted-foreground w-14 text-right">{endMark == null ? "—" : fmt(endMark)}</span>
              <button className="btn-secondary-glass text-[11px] px-2 py-0.5" onClick={() => mark("end")}>Marcar</button>
            </div>
            <button className="btn-primary-glass text-xs" onClick={recognizeReference}>Reconocer el resto del video</button>
          </div>
        )}

        {error && <p role="alert" className="text-xs text-red-400"><AlertTriangle className="inline w-3.5 h-3.5 mr-1" />{error}</p>}

        {(result || (truth && videoUrl)) && (
          <div className="space-y-2">
            {result && (
              <Timeline label={`Lo que reconoce el modelo (${model.nombre})`} total={total} colorOf={colorOf} onSeek={seek}
                spans={result.spans.map((s) => ({ start: s.start, end: s.end, key: s.label, title: s.es, faded: s.needsReview }))} />
            )}
            {truth && source === "demo" && (
              <Timeline label="Anotación real (IKEA ASM)" total={total} colorOf={colorOf} onSeek={seek}
                spans={truth.segments.map((s) => ({ start: s.start, end: s.end, key: s.label, title: s.es }))} />
            )}
          </div>
        )}

        {result && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <p className="text-xs font-semibold mb-1">Operaciones en el orden en que ocurrieron</p>
              <ol className="text-xs space-y-1 max-h-64 overflow-auto pr-1">
                {order.map((s, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="w-5 text-right text-muted-foreground">{i + 1}.</span>
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colorOf(s.label) }} />
                    <button className="flex-1 text-left hover:underline" onClick={() => seek(s.start)}>{s.es}</button>
                    {s.needsReview
                      ? <span className="text-[10px] text-amber-500">revisar</span>
                      : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  </li>
                ))}
                {!order.length && <li className="text-muted-foreground">No reconoció operaciones de más de 1 s.</li>}
              </ol>
            </div>
            <div className="space-y-2">
              {result.agreement != null && (
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/[0.08]">
                  <p className="text-[11px] text-muted-foreground">Coincide con la anotación</p>
                  <p className="text-xl font-mono font-bold">{(result.agreement * 100).toFixed(1)} %</p>
                  <p className="text-[11px] text-muted-foreground">del tiempo tiene la acción correcta</p>
                </div>
              )}
              <div className="p-3 rounded-lg bg-white/[0.04] border border-white/[0.08]">
                <p className="text-[11px] text-muted-foreground flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Verificación del orden</p>
                {alerts.some((a) => a.kind !== "review") ? (
                  <ul className="mt-1 space-y-1 text-[11px] max-h-32 overflow-auto">
                    {alerts.filter((a) => a.kind !== "review").map((a) => (
                      <li key={`${a.kind}-${a.t}`}>
                        <button className="text-left hover:underline" onClick={() => seek(Math.max(0, a.t - 1))}>
                          <span className={a.kind === "skip" ? "text-red-400" : "text-orange-400"}>{clock(a.t)}</span> {a.message}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-xs text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Todos los ciclos siguen el orden</p>}
                <p className="mt-1 text-[10px] text-muted-foreground">Orden esperado: {stepOrder.map((l) => result.spans.find((s) => s.label === l)?.es ?? l).join(" → ") || "—"}</p>
              </div>
              {product && finalAssembly && (
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/[0.08]">
                  <p className="text-[11px] text-muted-foreground">Estructura de «{product.nombre}» al final del video</p>
                  <AssemblyDiagram product={product} state={finalAssembly} className="w-full max-w-[12rem] h-auto my-1.5" />
                  <PartsList product={product} state={finalAssembly} />
                  <p className="mt-1 text-[10px] text-muted-foreground">Se cuenta una pieza cada vez que termina un paso de montarla (enroscar, fijar, deslizar, insertar).</p>
                </div>
              )}
              {motionBySteps && motionBySteps.length > 0 && (
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/[0.08]">
                  <p className="text-[11px] text-muted-foreground">Movimiento de las manos por paso</p>
                  <ul className="mt-1 space-y-0.5 text-[11px]">
                    {motionBySteps.map((m) => (
                      <li key={m.label} className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: colorOf(m.label) }} />
                        <span className="flex-1 truncate">{m.es}</span>
                        <span className="font-mono">{fmtDistance(m.cm / m.n)}</span><span className="text-muted-foreground">/vez</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[10px] text-muted-foreground">Aproximado: usa el ancho de hombros (≈ 40 cm) como regla. Sirve para comparar pasos y operarios.</p>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">Los tramos tenues tienen poca confianza: el modelo duda y conviene revisarlos.</p>
            </div>
          </div>
        )}
      </Step>
    </section>
  );
};

export default VisionTestPanel;
