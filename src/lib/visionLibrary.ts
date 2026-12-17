/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Biblioteca de videos del Laboratorio de Vision AI. Los videos se guardan en este navegador
// (IndexedDB) y nunca se suben a un servidor: son del puesto de trabajo del usuario.
import type { Sample } from "@/lib/browserOps/operationMemory";
import type { Recognition, Teaching } from "@/lib/visionAuto";
import type { OwnModel } from "@/lib/visionTrainer";

export type VideoStatus = "nuevo" | "analizado" | "reconocido";

export type LabVideo = {
  id: string;
  name: string;
  size: number;
  /** Duración en segundos (0 si el navegador no la pudo leer). */
  duration: number;
  addedAt: string;
  status: VideoStatus;
  /** Miniatura JPEG pequeña como data URL (vacía si no se pudo generar). */
  thumb: string;
  blob: Blob;
  /** Operaciones reconocidas (automáticas, enseñadas o corregidas). */
  recognition?: Recognition;
};

/** Tope por video: un ensamble de 10–20 ciclos grabado con el celular cabe de sobra. */
export const MAX_VIDEO_BYTES = 1024 ** 3; // 1 GB

export const STATUS_LABEL: Record<VideoStatus, string> = {
  nuevo: "Nuevo",
  analizado: "Analizado",
  reconocido: "Operaciones reconocidas",
};

const STATUS_RANK: Record<VideoStatus, number> = { nuevo: 0, analizado: 1, reconocido: 2 };

/** El estado solo avanza: volver a abrir un video ya reconocido no lo devuelve a «analizado». */
export function advanceStatus(current: VideoStatus, next: VideoStatus): VideoStatus {
  return STATUS_RANK[next] > STATUS_RANK[current] ? next : current;
}

/** Valida un archivo antes de guardarlo. Devuelve el motivo del rechazo o null si sirve. */
export function rejectReason(file: { name: string; type: string; size: number }): string | null {
  const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
  if (!isVideo) return `«${file.name}» no es un video (usa MP4, WebM o MOV).`;
  if (file.size === 0) return `«${file.name}» está vacío.`;
  if (file.size > MAX_VIDEO_BYTES) return `«${file.name}» pesa ${formatBytes(file.size)}; el máximo es ${formatBytes(MAX_VIDEO_BYTES)}.`;
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString("es-CO", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

export function formatDuration(s: number): string {
  if (!Number.isFinite(s) || s <= 0) return "—";
  const t = Math.round(s);
  const m = Math.floor(t / 60);
  return `${m}:${String(t % 60).padStart(2, "0")}`;
}

/** Resumen para la cabecera del laboratorio. */
export function summarize(videos: Pick<LabVideo, "status" | "duration">[]) {
  return {
    total: videos.length,
    reconocidos: videos.filter((v) => v.status === "reconocido").length,
    minutos: videos.reduce((a, v) => a + (Number.isFinite(v.duration) ? v.duration : 0), 0) / 60,
  };
}

/** Qué le toca hacer al usuario ahora: el laboratorio siempre sugiere un único siguiente paso. */
export function nextStep(videos: Pick<LabVideo, "status" | "recognition">[], taught = false): { tab: "videos" | "revisar" | "modelo"; text: string } {
  if (!videos.length) return { tab: "videos", text: "Sube el video de tu proceso (o prueba con el video de ejemplo)." };
  if (!taught) return { tab: "revisar", text: "Enseña los pasos una sola vez en «Enseñar y revisar»: marca un ciclo y Kronos reconoce el resto solo." };
  const doubtful = videos.filter((v) => v.recognition?.segments.some((s) => s.needsReview)).length;
  if (doubtful) return { tab: "revisar", text: `Revisa ${doubtful} video(s) con tramos dudosos: un clic por tramo.` };
  if (videos.some((v) => v.status !== "reconocido")) return { tab: "videos", text: "Kronos está analizando tus videos; aparecerán en «Enseñar y revisar» al terminar." };
  return { tab: "modelo", text: "Todo revisado: entrena tu modelo propio en «Entrenar» (segundos, en tu navegador)." };
}

// ── Almacenamiento (base propia: no toca la de los modelos entrenados) ──
// v1: videos. v2: + vectores de cada video (para no recalcularlos) + lo enseñado.
const DB = "kronos-vision-lab";
const VIDEOS = "videos";
const FEATURES = "vectores";
const META = "meta";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VIDEOS)) db.createObjectStore(VIDEOS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(FEATURES)) db.createObjectStore(FEATURES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listVideos(): Promise<LabVideo[]> {
  const all = await tx<LabVideo[]>(VIDEOS, "readonly", (s) => s.getAll() as IDBRequest<LabVideo[]>);
  return all.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}
export const putVideo = (v: LabVideo) => tx(VIDEOS, "readwrite", (s) => s.put(v));
export async function deleteVideo(id: string) {
  await tx(VIDEOS, "readwrite", (s) => s.delete(id));
  await tx(FEATURES, "readwrite", (s) => s.delete(id));
}

/** Vectores DINOv2 de un video, muestreados a `fps`. */
export type VideoFeatures = { id: string; fps: number; samples: Sample[] };
export const getFeatures = (id: string) => tx<VideoFeatures | undefined>(FEATURES, "readonly", (s) => s.get(id) as IDBRequest<VideoFeatures | undefined>);
export const putFeatures = (f: VideoFeatures) => tx(FEATURES, "readwrite", (s) => s.put(f));

export const getTeaching = () => tx<Teaching | undefined>(META, "readonly", (s) => s.get("enseñanza") as IDBRequest<Teaching | undefined>);
export const putTeaching = (t: Teaching) => tx(META, "readwrite", (s) => s.put(t, "enseñanza"));

/** Versiones del modelo propio entrenado en el navegador, y cuál está activa. */
export async function listOwnModels(): Promise<OwnModel[]> {
  const all = await tx<OwnModel[] | undefined>(META, "readonly", (s) => s.get("modelos") as IDBRequest<OwnModel[] | undefined>);
  return (all ?? []).sort((a, b) => b.version - a.version);
}
export async function addOwnModel(m: OwnModel) {
  const all = await listOwnModels();
  await tx(META, "readwrite", (s) => s.put([m, ...all.filter((x) => x.version !== m.version)], "modelos"));
}
export const getActiveVersion = () => tx<number | undefined>(META, "readonly", (s) => s.get("modelo-activo") as IDBRequest<number | undefined>);
export const setActiveVersion = (v: number) => tx(META, "readwrite", (s) => s.put(v, "modelo-activo"));

/** El modelo activo, solo si fue entrenado con los mismos pasos que se enseñaron ahora. */
export async function getActiveModel(stepNames: string[]): Promise<OwnModel | null> {
  const [v, all] = await Promise.all([getActiveVersion(), listOwnModels()]);
  const m = all.find((x) => x.version === v);
  return m && m.stepNames.join("\u0000") === stepNames.join("\u0000") ? m : null;
}

/** Videos aptos para entrenar: con operaciones de los pasos enseñados y TODO confirmado (nada dudoso entra). */
export function trainable(videos: LabVideo[], teaching: Teaching | null): LabVideo[] {
  if (!teaching) return [];
  const key = teaching.stepNames.join("\u0000");
  return videos.filter((v) => v.recognition && v.recognition.stepNames.join("\u0000") === key
    && v.recognition.segments.length > 0 && v.recognition.segments.every((s) => !s.needsReview));
}
