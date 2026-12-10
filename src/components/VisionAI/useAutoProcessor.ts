/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Cola en segundo plano del laboratorio: cada video nuevo se recorre una sola vez (manos → DINOv2),
// sus vectores se guardan y, si ya hay pasos enseñados, sus operaciones se reconocen solas.
// Un video a la vez, cancelable, y sin pisar nunca lo que el usuario ya corrigió a mano.
import { useCallback, useEffect, useRef, useState } from "react";
import { Embedder } from "@/lib/browserOps/embedder";
import { sampleVideo } from "@/lib/browserOps/videoSampler";
import type { Segment } from "@/lib/browserOps/operationMemory";
import { REF_FPS, friendlyError, recognizeWithTeacher, type Teaching } from "@/lib/visionAuto";
import { recognizeWithModel } from "@/lib/visionTrainer";
import { getActiveModel, getFeatures, getTeaching, putFeatures, putTeaching, putVideo, type LabVideo } from "@/lib/visionLibrary";

export type Processing = { id: string; phase: "modelo" | "video"; done: number; total: number; download: number };

export function useAutoProcessor(videos: LabVideo[], refresh: () => Promise<unknown>) {
  const [processing, setProcessing] = useState<Processing | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [teaching, setTeaching] = useState<Teaching | null>(null);
  const [paused, setPaused] = useState(false);
  const embedderRef = useRef<Embedder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busy = useRef(false);
  // Lo enseñado más reciente: un video que termina de procesarse usa siempre la última versión.
  const teachingRef = useRef<Teaching | null>(null);
  teachingRef.current = teaching;

  useEffect(() => { getTeaching().then((t) => setTeaching(t ?? null)).catch(() => setTeaching(null)); }, []);
  useEffect(() => () => { abortRef.current?.abort(); embedderRef.current?.dispose(); }, []);

  /** Reconoce un video con lo enseñado (si hay). No toca videos corregidos ni el video maestro. */
  const recognizeOne = useCallback(async (v: LabVideo, t: Teaching | null): Promise<LabVideo> => {
    if (!t || v.id === t.videoId || v.recognition?.origin === "corregido") return v;
    const [teacher, target, own] = await Promise.all([getFeatures(t.videoId), getFeatures(v.id), getActiveModel(t.stepNames).catch(() => null)]);
    if (!target) return v;
    // Con un modelo propio activo (entrenado con estos mismos pasos) se usa ese; si no, la referencia.
    let segments: Segment[];
    if (own) segments = recognizeWithModel(own, target.samples, 1 / REF_FPS);
    else if (teacher) segments = recognizeWithTeacher(teacher.samples, t, target.samples).segments;
    else return v;
    return { ...v, status: "reconocido", recognition: { stepNames: t.stepNames, segments, origin: "auto", at: new Date().toISOString(), model: own ? `v${own.version}` : "referencia" } };
  }, []);

  // Autorreparación: videos ya analizados que quedaron sin reconocer (p. ej. se cerró la pestaña a mitad).
  useEffect(() => {
    const t = teaching;
    if (!t) return;
    const stale = videos.filter((v) => v.status === "analizado" && !v.recognition && v.id !== t.videoId);
    if (!stale.length) return;
    let cancelled = false;
    (async () => {
      for (const v of stale) {
        if (cancelled) return;
        const updated = await recognizeOne(v, t).catch(() => v);
        if (updated !== v) await putVideo(updated);
      }
      if (!cancelled) await refresh();
    })();
    return () => { cancelled = true; };
  }, [teaching, videos, recognizeOne, refresh]);

  // Toma el siguiente video nuevo de la cola.
  useEffect(() => {
    if (busy.current || paused) return;
    const next = videos.find((v) => v.status === "nuevo" && !failed[v.id]);
    if (!next) return;
    busy.current = true;
    const abort = new AbortController();
    abortRef.current = abort;
    const url = URL.createObjectURL(next.blob);
    (async () => {
      try {
        setProcessing({ id: next.id, phase: "modelo", done: 0, total: 0, download: 0 });
        embedderRef.current ??= new Embedder((_, p) => setProcessing((s) => (s ? { ...s, download: Math.round(p) } : s)));
        await embedderRef.current.init();
        setProcessing((s) => (s ? { ...s, phase: "video" } : s));
        const samples = await sampleVideo(url, embedderRef.current, {
          fps: REF_FPS, signal: abort.signal,
          onProgress: (p) => setProcessing((s) => (s ? { ...s, done: p.done, total: p.total } : s)),
        });
        await putFeatures({ id: next.id, fps: REF_FPS, samples });
        const analyzed: LabVideo = { ...next, status: "analizado" };
        await putVideo(await recognizeOne(analyzed, teachingRef.current));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setFailed((f) => ({ ...f, [next.id]: friendlyError((e as Error).message) }));
          embedderRef.current?.dispose(); embedderRef.current = null;
        }
      } finally {
        URL.revokeObjectURL(url);
        busy.current = false;
        setProcessing(null);
        await refresh();
      }
    })();
  }, [videos, failed, paused, recognizeOne, refresh]);

  /** El usuario enseñó los pasos en un video: se guarda y se reconocen todos los demás. */
  const teach = useCallback(async (t: Teaching, teacherSegments: Segment[]) => {
    await putTeaching(t);
    setTeaching(t);
    const teacher = videos.find((v) => v.id === t.videoId);
    if (teacher) {
      await putVideo({ ...teacher, status: "reconocido", recognition: { stepNames: t.stepNames, segments: teacherSegments, origin: "enseñado", at: t.at } });
    }
    for (const v of videos) {
      if (v.id === t.videoId || v.status === "nuevo") continue;
      const updated = await recognizeOne(v, t);
      if (updated !== v) await putVideo(updated);
    }
    await refresh();
  }, [videos, recognizeOne, refresh]);

  /** Tras activar un modelo nuevo: vuelve a reconocer lo automático (nunca lo revisado a mano). */
  const reRecognize = useCallback(async () => {
    const t = teachingRef.current;
    if (!t) return;
    for (const v of videos) {
      if (v.recognition?.origin !== "auto") continue;
      const updated = await recognizeOne(v, t).catch(() => v);
      if (updated !== v) await putVideo(updated);
    }
    await refresh();
  }, [videos, recognizeOne, refresh]);

  const retry = (id: string) => setFailed((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== id)));
  const cancel = () => { setPaused(true); abortRef.current?.abort(); };
  const resume = () => setPaused(false);

  return { processing, failed, teaching, paused, teach, retry, cancel, resume, reRecognize };
}
