/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Biblioteca de videos del Laboratorio de Vision AI. Los videos se guardan en este navegador
// (IndexedDB) y nunca se suben a un servidor: son del puesto de trabajo del usuario.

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
export function nextStep(videos: Pick<LabVideo, "status">[]): { tab: "videos" | "revisar" | "modelo"; text: string } {
  if (!videos.length) return { tab: "videos", text: "Sube el video de tu proceso (o prueba con el video de ejemplo)." };
  if (!videos.some((v) => v.status === "reconocido")) return { tab: "revisar", text: "Abre un video en «Revisar» y deja que Kronos reconozca las operaciones." };
  return { tab: "modelo", text: "Con varios videos revisados, entrena un modelo propio para este proceso." };
}

// ── Almacenamiento (base propia: no toca la de los modelos entrenados) ──
const DB = "kronos-vision-lab";
const STORE = "videos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listVideos(): Promise<LabVideo[]> {
  const all = await tx<LabVideo[]>("readonly", (s) => s.getAll() as IDBRequest<LabVideo[]>);
  return all.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}
export const putVideo = (v: LabVideo) => tx("readwrite", (s) => s.put(v));
export const deleteVideo = (id: string) => tx("readwrite", (s) => s.delete(id));
