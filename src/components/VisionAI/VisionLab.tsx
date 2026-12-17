/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Laboratorio de Vision AI: un solo lugar para subir los videos del proceso, revisar lo que el
// modelo reconoce, entrenar un modelo propio y ver resultados. Todo corre en el navegador: los
// videos se guardan en este equipo y no se suben a ningún servidor.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, Award, BookOpen, Check, CheckCircle2, ChevronDown, Cpu, Database, ExternalLink, Film, GraduationCap, HelpCircle, Layers,
  ListChecks, Lock, Rocket, ScanEye, Sparkles, Trash2, Upload, Video,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import {
  STATUS_LABEL, advanceStatus, deleteVideo, getActiveVersion, getFeatures, formatBytes, formatDuration, listVideos, nextStep, putVideo, rejectReason, summarize, trainable,
  type LabVideo,
} from "@/lib/visionLibrary";
import { BASELINE, ENCODERS, FURNITURE, HEADS, TRAIN_LINKS } from "@/lib/visionTraining";
import { listStoredModels } from "@/lib/visionModels";
import VisionTestPanel, { type LabSelection } from "./VisionTestPanel";
import TrainingRunsCard from "./TrainingRunsCard";
import ReviewBoard from "./ReviewBoard";
import TrainHere from "./TrainHere";
import { useAutoProcessor } from "./useAutoProcessor";
import type { Segment, TaughtSpan } from "@/lib/browserOps/operationMemory";
import { LabCard as Card } from "./LabCard";
import WelcomeGuide from "./WelcomeGuide";
import TrainingChecklist from "./TrainingChecklist";
import { markWelcomeSeen, stepDone, welcomeSeen, type GuideInput } from "@/lib/visionGuide";

type Tab = "videos" | "revisar" | "modelo" | "resultados";
const TABS: { id: Tab; n: number; label: string; hint: string; icon: React.ElementType }[] = [
  { id: "videos", n: 1, label: "Subir videos", hint: "Graba la operación y súbela", icon: Video },
  { id: "revisar", n: 2, label: "Enseñar y revisar", hint: "Marca los pasos una vez y confirma", icon: GraduationCap },
  { id: "modelo", n: 3, label: "Entrenar", hint: "Kronos aprende tu proceso", icon: Cpu },
  { id: "resultados", n: 4, label: "Precisión", hint: "Qué tan bien acierta", icon: Award },
];

const BEST_COMMERCIAL = BASELINE.find((b) => b.encoder === "hands_dino")!;
const BEST_OVERALL = BASELINE.reduce((a, b) => (b.f1_50 > a.f1_50 ? b : a));
/** Cadenas que dependen de VideoMAE (CC BY-NC): solo investigación. */
const NON_COMMERCIAL = new Set(["videomae", "fusion"]);
const num = (v: number, d = 1) => v.toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });

/** Lee duración y una miniatura del video sin subirlo a ningún lado. Nunca falla: si el formato no
 * se puede decodificar en este navegador, devuelve duración 0 y miniatura vacía. */
function probeVideo(blob: Blob): Promise<{ duration: number; thumb: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    v.muted = true; v.preload = "metadata"; v.playsInline = true;
    let duration = 0;
    const done = (thumb = "") => { clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); resolve({ duration, thumb }); };
    const timer = setTimeout(() => done(), 10_000);
    v.onerror = () => done();
    v.onloadedmetadata = () => {
      duration = Number.isFinite(v.duration) ? v.duration : 0;
      v.currentTime = Math.min(1, duration / 3 || 0);
    };
    v.onseeked = () => {
      try {
        const w = 320, h = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d")?.drawImage(v, 0, 0, w, h);
        done(c.toDataURL("image/jpeg", 0.7));
      } catch {
        done();
      }
    };
    v.src = url;
  });
}

const Kpi: React.FC<{ icon: React.ElementType; label: string; value: string; detail: string; accent?: boolean }> = ({ icon: Icon, label, value, detail, accent }) => (
  <div className={`rounded-xl p-3 border ${accent ? "border-primary/40 bg-primary/[0.07]" : "border-white/[0.08] bg-white/[0.03]"}`}>
    <p className="text-[11px] text-muted-foreground flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" />{label}</p>
    <p className="text-2xl font-display font-bold text-foreground mt-1 tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{detail}</p>
  </div>
);

const StatusBadge: React.FC<{ status: LabVideo["status"] }> = ({ status }) => {
  const cls = status === "reconocido" ? "bg-emerald-500/15 text-emerald-400" : status === "analizado" ? "bg-sky-500/15 text-sky-400" : "bg-white/10 text-muted-foreground";
  return <span className={`text-[10px] px-2 py-0.5 rounded-full ${cls}`}>{STATUS_LABEL[status]}</span>;
};

const VisionLab: React.FC = () => {
  const [tab, setTab] = useState<Tab>("videos");
  const [videos, setVideos] = useState<LabVideo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [selection, setSelection] = useState<LabSelection | null>(null);
  const [trainedCount, setTrainedCount] = useState(0);
  const [ownActive, setOwnActive] = useState<number | null>(null);
  const loadActive = useCallback(() => getActiveVersion().then((v) => setOwnActive(v ?? null)).catch(() => setOwnActive(null)), []);
  useEffect(() => { void loadActive(); }, [loadActive]);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => listVideos().then(setVideos).catch(() => setVideos([])).finally(() => setLoaded(true)), []);
  useEffect(() => { void refresh(); listStoredModels().then((m) => setTrainedCount(m.length)).catch(() => setTrainedCount(0)); }, [refresh]);

  const auto = useAutoProcessor(videos, refresh);
  const stats = summarize(videos);
  const next = nextStep(videos, !!auto.teaching);
  const guide: GuideInput = {
    videos: videos.length,
    taught: !!auto.teaching,
    doubtful: videos.filter((v) => v.recognition?.segments.some((s) => s.needsReview)).length,
    ready: trainable(videos, auto.teaching).length,
    ownActive,
  };
  const [showWelcome, setShowWelcome] = useState(() => !welcomeSeen());
  const closeWelcome = () => { markWelcomeSeen(true); setShowWelcome(false); };

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    for (const f of list) {
      const why = rejectReason(f);
      if (why) { toast.error(why); continue; }
      setAdding((n) => n + 1);
      try {
        const { duration, thumb } = await probeVideo(f);
        await putVideo({ id: crypto.randomUUID(), name: f.name, size: f.size, duration, addedAt: new Date().toISOString(), status: "nuevo", thumb, blob: f });
        if (!duration) toast.warning(`«${f.name}» se guardó, pero este navegador no pudo leer su duración: si no se reproduce, conviértelo a MP4.`);
      } catch (e) {
        const quota = (e as DOMException)?.name === "QuotaExceededError";
        toast.error(quota ? "No hay espacio en este navegador para más videos. Borra alguno o libera espacio." : `No se pudo guardar «${f.name}».`);
      } finally {
        setAdding((n) => n - 1);
      }
    }
    await refresh();
  };

  const openInReview = async (v: LabVideo) => {
    const f = await getFeatures(v.id).catch(() => undefined);
    setSelection({ id: v.id, url: URL.createObjectURL(v.blob), name: v.name, samples: f?.samples });
    setTab("revisar");
  };

  const saveReview = async (v: LabVideo, segments: Segment[]) => {
    const origin = v.recognition?.origin === "enseñado" ? "enseñado" : "corregido";
    await putVideo({ ...v, status: "reconocido", recognition: { ...v.recognition!, segments, origin, at: new Date().toISOString() } });
    await refresh();
  };

  const onTeach = useCallback((videoId: string, stepNames: string[], spans: TaughtSpan[], segments: Segment[]) => {
    void auto.teach({ videoId, stepNames, spans, at: new Date().toISOString() }, segments)
      .then(() => toast.success("Pasos aprendidos: Kronos reconocerá solo tus otros videos."))
      .catch(() => toast.error("No se pudieron guardar los pasos enseñados."));
  }, [auto]);

  const remove = async (v: LabVideo) => {
    if (!window.confirm(`¿Borrar «${v.name}» del laboratorio? Se elimina solo de este navegador.`)) return;
    await deleteVideo(v.id);
    if (selection?.id === v.id) setSelection(null);
    await refresh();
  };

  const onProgress = useCallback(async (id: string, status: "analizado" | "reconocido") => {
    const v = videos.find((x) => x.id === id);
    if (!v) return;
    const s = advanceStatus(v.status, status);
    if (s === v.status) return;
    await putVideo({ ...v, status: s });
    await refresh();
  }, [videos, refresh]);

  const chart = useMemo(() => [...BASELINE].sort((a, b) => b.f1_50 - a.f1_50).map((b) => ({
    name: b.experimento, f1: b.f1_50, sd: b.f1_50_sd ?? 0, commercial: !NON_COMMERCIAL.has(b.encoder),
  })), []);

  return (
    <div className="space-y-4 animate-fade-in">
      {showWelcome && (
        <WelcomeGuide
          onStart={() => { closeWelcome(); setTab("videos"); fileRef.current?.click(); }}
          onExample={() => { closeWelcome(); setSelection(null); setTab("revisar"); }}
          onClose={closeWelcome}
        />
      )}

      {/* Cabecera: qué es, cómo va y qué sigue */}
      {!showWelcome && (
      <section className="glass-card p-5 space-y-4 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
        <div className="flex items-start gap-3 relative">
          <div className="flex-1 min-w-0">
            <h2 className="font-display font-bold text-foreground text-lg leading-tight">Mide tus operaciones con video</h2>
            <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
              Sube un video de la operación, enseña los pasos una vez y Kronos mide el tiempo de cada paso en todos los ciclos.
            </p>
            <p className="text-[11px] text-emerald-400/90 mt-1.5 flex items-center gap-1"><Lock className="w-3 h-3" />Los videos se quedan en este equipo: no se suben a ningún servidor.</p>
          </div>
          <button onClick={() => setShowWelcome(true)} className="btn-secondary-glass text-xs flex items-center gap-1 shrink-0"><HelpCircle className="w-3.5 h-3.5" /> ¿Cómo funciona?</button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 relative">
          <Kpi icon={Film} label="Videos subidos" value={String(stats.total)} detail={stats.total ? `${num(stats.minutos)} min de operación` : "Aún no hay videos"} />
          <Kpi icon={ListChecks} label="Videos con pasos medidos" value={`${stats.reconocidos} de ${stats.total}`} detail={guide.doubtful ? `${guide.doubtful} con tramos por confirmar` : stats.reconocidos ? "Todo confirmado" : "Enseña los pasos para empezar"} />
          <Kpi icon={Cpu} accent label="Modelo que usa Kronos" value={ownActive ? `Tuyo · v${ownActive}` : "Referencia"}
            detail={ownActive ? "Entrenado con tus videos" : trainedCount ? `${trainedCount} modelo(s) de Kaggle/Colab guardados` : "Aún no entrenas uno propio"} />
        </div>
        <div className="relative flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2">
          <Sparkles className="w-4 h-4 text-primary shrink-0" />
          <p className="text-xs text-foreground flex-1"><b>Lo que sigue:</b> {next.text}</p>
          {tab !== next.tab && (
            <button onClick={() => setTab(next.tab)} className="btn-primary-glass text-xs flex items-center gap-1">Ir <ArrowRight className="w-3.5 h-3.5" /></button>
          )}
        </div>
      </section>
      )}

      {/* Pasos del laboratorio */}
      <nav role="tablist" aria-label="Pasos del laboratorio" className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {TABS.map((t) => {
          const on = tab === t.id;
          const done = stepDone(t.id, guide);
          return (
            <button key={t.id} role="tab" aria-selected={on} aria-controls={`lab-${t.id}`} onClick={() => setTab(t.id)}
              className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${on ? "border-primary bg-primary/10" : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]"}`}>
              <span className="flex items-center gap-2">
                <span className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center ${on ? "bg-primary text-primary-foreground" : done ? "bg-emerald-500/20 text-emerald-400" : "bg-white/10 text-muted-foreground"}`}
                  aria-label={done ? `Paso ${t.n} hecho` : `Paso ${t.n}`}>{done ? <Check className="w-3.5 h-3.5" /> : t.n}</span>
                <t.icon className={`w-4 h-4 ${on ? "text-primary" : "text-muted-foreground"}`} />
                <span className={`text-sm font-semibold ${on ? "text-foreground" : "text-muted-foreground"}`}>{t.label}</span>
              </span>
              <span className="block text-[11px] text-muted-foreground mt-1 pl-8">{t.hint}</span>
            </button>
          );
        })}
      </nav>

      {/* 1 · Videos */}
      <div id="lab-videos" role="tabpanel" hidden={tab !== "videos"} className="space-y-4">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); void addFiles(e.dataTransfer.files); }}
          className={`glass-card p-8 text-center border-2 border-dashed transition-colors ${dragOver ? "border-primary bg-primary/[0.06]" : "border-white/10"}`}>
          <Upload className="w-8 h-8 text-primary mx-auto" />
          <p className="font-display font-bold text-foreground mt-2">Arrastra aquí los videos de tu proceso</p>
          <p className="text-xs text-muted-foreground mt-1">MP4, WebM o MOV · puedes subir varios a la vez · hasta 1 GB cada uno</p>
          <div className="flex flex-wrap justify-center gap-2 mt-4">
            <button onClick={() => fileRef.current?.click()} className="btn-primary-glass text-xs flex items-center gap-1"><Upload className="w-3.5 h-3.5" /> Elegir videos</button>
            <button onClick={() => { setSelection(null); setTab("revisar"); }} className="btn-secondary-glass text-xs flex items-center gap-1"><Film className="w-3.5 h-3.5" /> Probar con el video de ejemplo</button>
          </div>
          <input ref={fileRef} type="file" accept="video/*" multiple className="hidden" aria-label="Videos del proceso"
            onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
          <p className="text-[11px] text-muted-foreground mt-4">Consejo: cámara fija, de frente a la mesa, con brazos y manos a la vista. Mejor 10–20 ciclos seguidos.</p>
          {adding > 0 && <p role="status" className="text-xs text-primary mt-2">Guardando {adding} video(s)…</p>}
          {(auto.processing || auto.paused) && (
            <p className="text-[11px] text-muted-foreground mt-2">
              {auto.paused ? "Análisis automático en pausa. " : "Kronos analiza tus videos en segundo plano (puedes seguir trabajando). "}
              <button className="underline text-primary" onClick={auto.paused ? auto.resume : auto.cancel}>{auto.paused ? "Reanudar" : "Pausar"}</button>
            </p>
          )}
        </div>

        {loaded && videos.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {videos.map((v) => (
              <article key={v.id} className={`glass-card overflow-hidden flex flex-col ${selection?.id === v.id ? "ring-1 ring-primary" : ""}`}>
                <button onClick={() => void openInReview(v)} className="relative aspect-video bg-black/60 group" aria-label={`Revisar ${v.name}`}>
                  {v.thumb ? <img src={v.thumb} alt="" className="w-full h-full object-cover opacity-90 group-hover:opacity-100" /> : <Video className="w-8 h-8 text-muted-foreground absolute inset-0 m-auto" />}
                  <span className="absolute bottom-1.5 right-1.5 text-[10px] font-mono bg-black/70 text-white rounded px-1.5 py-0.5">{formatDuration(v.duration)}</span>
                </button>
                <div className="p-3 space-y-2 flex-1 flex flex-col">
                  <p className="text-xs font-semibold text-foreground truncate" title={v.name}>{v.name}</p>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <StatusBadge status={v.status} />
                    <span>{formatBytes(v.size)}</span>
                    <span className="ml-auto">{new Date(v.addedAt).toLocaleDateString("es-CO")}</span>
                  </div>
                  {auto.processing?.id === v.id && (
                    <div role="status" className="text-[11px] text-primary">
                      {auto.processing.phase === "modelo"
                        ? `Preparando el modelo de visión (solo la primera vez)… ${auto.processing.download || 0} %`
                        : `Analizando ${auto.processing.done} de ${auto.processing.total || "…"} cuadros`}
                      <div className="h-1 bg-white/10 rounded mt-1"><div className="h-1 bg-primary rounded transition-all"
                        style={{ width: `${auto.processing.phase === "modelo" ? auto.processing.download : (auto.processing.done / Math.max(1, auto.processing.total)) * 100}%` }} /></div>
                    </div>
                  )}
                  {auto.failed[v.id] && (
                    <p className="text-[11px] text-red-400">No se pudo analizar: {auto.failed[v.id]}{" "}
                      <button className="underline" onClick={() => auto.retry(v.id)}>Reintentar</button></p>
                  )}
                  {v.recognition && (() => {
                    const n = v.recognition.segments.filter((s) => s.needsReview).length;
                    return <p className={`text-[11px] ${n ? "text-amber-400" : "text-emerald-400"}`}>{n ? `${n} tramo(s) por revisar` : "Operaciones confirmadas"}</p>;
                  })()}
                  <div className="flex gap-2 mt-auto pt-1">
                    <button onClick={() => void openInReview(v)} className="btn-primary-glass text-xs flex-1 flex items-center justify-center gap-1"><ScanEye className="w-3.5 h-3.5" /> Revisar</button>
                    <button onClick={() => void remove(v)} aria-label={`Borrar ${v.name}`} className="btn-secondary-glass text-xs px-2"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 2 · Revisar (siempre montado: conserva el análisis al cambiar de pestaña) */}
      <div id="lab-revisar" role="tabpanel" hidden={tab !== "revisar"} className="space-y-4">
        <ReviewBoard videos={videos} teaching={auto.teaching} onSave={(v, s) => void saveReview(v, s)} onOpen={(v) => void openInReview(v)} />
        <VisionTestPanel selection={selection} onProgress={onProgress} onGoTrain={() => setTab("modelo")} onTeach={onTeach} />
      </div>

      {/* 3 · Modelo */}
      <div id="lab-modelo" role="tabpanel" hidden={tab !== "modelo"} className="space-y-4">
        <TrainingChecklist guide={guide} onGo={setTab} />
        <TrainHere videos={videos} teaching={auto.teaching} onActivated={() => { void loadActive(); void auto.reRecognize(); }} />

        <details className="glass-card group">
          <summary className="cursor-pointer list-none p-4 flex items-center gap-2 text-sm font-semibold text-foreground">
            <Rocket className="w-4 h-4 text-primary" /> Opciones avanzadas
            <span className="text-[11px] font-normal text-muted-foreground">· GPU gratis en Kaggle/Colab, curvas de esas corridas y arquitectura</span>
            <ChevronDown className="w-4 h-4 ml-auto text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4 space-y-4">
          <Card title="Entrenamiento pesado con GPU gratis" subtitle="Kaggle o Colab · solo si quieres modelos grandes; no hace falta para empezar" icon={<Rocket className="w-4 h-4 text-primary" />}>
            <ol className="text-xs text-muted-foreground list-decimal pl-4 space-y-1">
              <li>Crea un token de Hugging Face con permiso de escritura (ahí se guarda todo, en privado).</li>
              <li>Abre el notebook, guarda el token como secreto <code>HF_TOKEN</code> y activa GPU T4 e Internet.</li>
              <li>Dale <em>Run all</em>. Si se corta, <em>Run all</em> otra vez: retoma donde quedó.</li>
              <li>Míralo en vivo: una línea por época en el notebook o, con la clave opcional <code>WANDB_API_KEY</code>, gráficas en el celular.</li>
              <li>Al terminar, el notebook dibuja las curvas y explica los números. Descarga <code>kronos_vision_resultados.json</code> y cárgalo abajo para verlas aquí; el modelo (<code>.json</code>) se carga en «Enseñar y revisar».</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              {([[TRAIN_LINKS.hfToken, "Token"], [TRAIN_LINKS.kaggle, "Kaggle"], [TRAIN_LINKS.colab, "Colab"], [TRAIN_LINKS.wandbKey, "Clave W&B (opcional)"], [TRAIN_LINKS.wandbLive, "Ver en vivo"]] as const).map(([href, label]) => (
                <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="btn-secondary-glass text-xs flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> {label}</a>
              ))}
            </div>
          </Card>

          <TrainingRunsCard />

          <Card title="Arquitectura del modelo" subtitle="Cómo está hecho, para quien quiera el detalle" icon={<Layers className="w-4 h-4 text-primary" />}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {([["1 · Encoder: ve el video (congelado)", ENCODERS, true], ["2 · Cabeza temporal: aprende las operaciones", HEADS, false]] as const).map(([title, rows, lic]) => (
                <div key={title}>
                  <p className="text-xs font-semibold mb-1">{title}</p>
                  <table className="w-full text-xs">
                    <tbody>
                      {rows.map((m) => (
                        <tr key={m.id} className="border-t border-white/[0.06]">
                          <td className="py-1.5 font-medium">{m.nombre}</td>
                          <td className="py-1.5 text-muted-foreground">{m.tipo}</td>
                          {lic && <td className="py-1.5 text-right"><span className={m.comercial ? "text-emerald-400" : "text-amber-400"}>{m.licencia}</span></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">Adam, tasa inicial 0,001 que baja a la mitad cuando la validación se estanca; parada temprana con la validación.</p>
          </Card>
          </div>
        </details>
      </div>

      {/* 4 · Resultados */}
      <div id="lab-resultados" role="tabpanel" hidden={tab !== "resultados"} className="space-y-4">
        <p className="text-xs text-muted-foreground glass-card px-4 py-3">
          Qué tan bien acierta el modelo base de Kronos en un piloto con videos públicos de ensamble. La precisión de <b>tu</b> modelo aparece en «Entrenar», en el historial de versiones.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Kpi icon={Award} accent label="Operaciones que el mejor modelo detecta enteras" value={`${Math.round(BEST_COMMERCIAL.f1_50)} de cada 100`} detail={`F1@50 ${num(BEST_COMMERCIAL.f1_50)} ±${num(BEST_COMMERCIAL.f1_50_sd ?? 0)} · ${BEST_COMMERCIAL.experimento}`} />
          <Kpi icon={CheckCircle2} label="Exactitud por cuadro" value={`${num(BEST_COMMERCIAL.exactitud)} %`} detail="Del tiempo, con la operación correcta" />
          <Kpi icon={BookOpen} label="Mejor de investigación" value={`F1@50 ${num(BEST_OVERALL.f1_50)}`} detail={`${BEST_OVERALL.experimento} · licencia no comercial`} />
        </div>

        <Card title="Comparación de modelos" subtitle="F1@50 en el test oficial del piloto (mesa auxiliar LACK, 6 videos que ningún modelo vio). Barra = media; línea = ±1 desviación entre semillas."
          icon={<Award className="w-4 h-4 text-primary" />}>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
                <CartesianGrid strokeOpacity={0.08} horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="name" width={230} tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: "rgba(10,14,20,0.95)", border: "1px solid rgba(255,255,255,0.1)", fontSize: 11 }}
                  formatter={(v: number, _n, p) => [`${num(v)}${p.payload.sd ? ` ± ${num(p.payload.sd)}` : ""}`, "F1@50"]} />
                <Bar dataKey="f1" radius={[0, 4, 4, 0]}>
                  {chart.map((c) => <Cell key={c.name} fill={c.name === BEST_COMMERCIAL.experimento ? "#22d3ee" : c.commercial ? "#64748b" : "#a78bfa"} />)}
                  <ErrorBar dataKey="sd" width={4} strokeWidth={1.5} stroke="#e2e8f0" direction="x" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#22d3ee]" />El que usa Kronos (uso comercial)</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#64748b]" />Uso comercial</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#a78bfa]" />Solo investigación (VideoMAE, CC BY-NC)</span>
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Cómo leer estas métricas" icon={<BookOpen className="w-4 h-4 text-primary" />}>
            <dl className="text-xs space-y-2">
              <div><dt className="font-semibold">Exactitud</dt><dd className="text-muted-foreground">Porcentaje del tiempo del video en que el modelo dice la operación correcta.</dd></div>
              <div><dt className="font-semibold">F1@50</dt><dd className="text-muted-foreground">De 0 a 100: cuántas operaciones detecta bien enteras (inicio y fin con al menos 50 % de solape). Es la métrica principal: exige acertar cada operación, no solo la mayoría del tiempo.</dd></div>
              <div><dt className="font-semibold">Edit</dt><dd className="text-muted-foreground">De 0 a 100: qué tan bien respeta el orden de las operaciones.</dd></div>
            </dl>
          </Card>
          <Card title="Con qué datos se entrenó" icon={<Database className="w-4 h-4 text-primary" />}>
            <ul className="text-xs space-y-1.5">
              {FURNITURE.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${f.disponible ? "bg-emerald-400" : "bg-amber-400"}`} />
                  <span className="font-medium flex-1">{f.nombre}</span>
                  <span className="text-muted-foreground">{f.disponible ? `${f.train + f.test} videos · ${f.acciones} acciones` : "sin datos públicos"}</span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-foreground">
              Honestidad ante todo: el piloto usa 11 videos de entrenamiento y 6 de prueba; con tan pocos datos las cifras pueden variar ±4–6 puntos.
              IKEA ASM (CC BY-NC 4.0) es solo para investigación: para producción, el modelo se entrena con los videos de tu proceso.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default VisionLab;
