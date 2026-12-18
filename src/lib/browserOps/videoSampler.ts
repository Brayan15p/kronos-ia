/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Recorre un video grabado a un ritmo fijo, encuentra las manos y el cuerpo con MediaPipe, recorta la zona de las manos
// y pide su vector al worker de visión. Todo en el navegador: el video no se sube a ningún lado.
import { handsBox, centerBox, type NormPoint } from "./handCrop";
import type { Embedder } from "./embedder";
import type { Sample } from "./operationMemory";

const WASM_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
/** MediaPipe Pose: codos (13, 14) y muñecas (15, 16), los mismos puntos COCO (7–10) del entrenamiento. */
const ARM_IDX = [13, 14, 15, 16];
/** Lado del recorte que recibe DINOv2 (su procesador lo lleva a 224 × 224). */
export const CROP_SIZE = 224;
/** Ancho máximo del cuadro para buscar manos: suficiente para MediaPipe y más rápido. */
const MAX_FRAME_WIDTH = 640;

export interface SampleProgress { done: number; total: number; msPerFrame: number }

/** Cuadro recién analizado, para mostrar en vivo qué está mirando el modelo. */
export interface SampleFrame {
  t: number;
  /** Cuadro reducido (máx. 640 px de ancho). Se reutiliza: cópialo en el mismo instante si lo necesitas. */
  frame: HTMLCanvasElement;
  /** Zona recortada que recibe el modelo, en píxeles del cuadro. */
  box: { x: number; y: number; size: number };
  /** Puntos de manos (o codos y muñecas) normalizados 0–1. */
  points: NormPoint[][];
  hands: boolean;
}

export interface SampleOptions {
  fps?: number;
  /** "hands": manos de MediaPipe (modo por referencia). "arms": codos y muñecas, como el entrenamiento. */
  crop?: "hands" | "arms";
  pad?: number;
  minSide?: number;
  /** Entrega el recorte de 224 × 224 tal cual a DINOv2 (sin el recorte central del procesador). */
  direct?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: SampleProgress) => void;
  /** Se llama con cada cuadro analizado (vista en vivo). Debe ser rápido: corre dentro del bucle. */
  onFrame?: (f: SampleFrame) => void;
}

type HandDetector = { detectForVideo(frame: HTMLCanvasElement, ts: number): { landmarks: NormPoint[][] }; close(): void };
type BodyPoint = NormPoint & { visibility?: number };
type BodyDetector = { detectForVideo(frame: HTMLCanvasElement, ts: number): { landmarks: BodyPoint[][] }; close(): void };

async function fileset() {
  const { FilesetResolver } = await import("@mediapipe/tasks-vision");
  return FilesetResolver.forVisionTasks(WASM_CDN);
}

/** Manos de MediaPipe (21 puntos cada una); null si no se pudo cargar (sin red, navegador antiguo). */
async function createHandDetector(): Promise<HandDetector | null> {
  try {
    const { HandLandmarker } = await import("@mediapipe/tasks-vision");
    const fs = await fileset();
    const make = (delegate: "GPU" | "CPU") => HandLandmarker.createFromOptions(fs, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate },
      runningMode: "VIDEO",
      numHands: 2,
    });
    try { return await make("GPU"); } catch { return await make("CPU"); }
  } catch {
    // Sin detector se sigue con el cuadro completo: menos preciso, pero el análisis no se detiene.
    return null;
  }
}

/**
 * Cuerpo completo de MediaPipe Pose (33 puntos con visibilidad). Sigue a la persona aunque las manos
 * se vean pequeñas o tapadas, y de ahí salen los codos y muñecas que usa el modelo entrenado.
 */
async function createBodyDetector(): Promise<BodyDetector | null> {
  try {
    const { PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const fs = await fileset();
    const make = (delegate: "GPU" | "CPU") => PoseLandmarker.createFromOptions(fs, {
      baseOptions: { modelAssetPath: POSE_MODEL, delegate }, runningMode: "VIDEO", numPoses: 1,
    });
    try { return await make("GPU"); } catch { return await make("CPU"); }
  } catch {
    return null;
  }
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => { video.removeEventListener("seeked", done); video.removeEventListener("error", fail); resolve(); };
    const fail = () => { video.removeEventListener("seeked", done); video.removeEventListener("error", fail); reject(new Error("No se pudo leer el video.")); };
    video.addEventListener("seeked", done);
    video.addEventListener("error", fail);
    video.currentTime = t;
  });
}

async function openVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("El navegador no puede abrir este video. Prueba con MP4 (H.264)."));
  });
  if (!Number.isFinite(video.duration)) {
    // Los clips grabados con la cámara (WebM de MediaRecorder) no traen duración: forzar a que la calcule.
    await new Promise<void>((resolve) => {
      const done = () => { video.removeEventListener("durationchange", check); resolve(); };
      const check = () => { if (Number.isFinite(video.duration)) done(); };
      video.addEventListener("durationchange", check);
      video.currentTime = 1e101;
      setTimeout(done, 5000);
    });
    video.currentTime = 0;
  }
  return video;
}

/** Muestrea el video a `fps` cuadros por segundo y devuelve un vector por instante. */
export async function sampleVideo(url: string, embedder: Embedder, opts: SampleOptions = {}): Promise<Sample[]> {
  const { fps = 2, signal, onProgress, onFrame, crop: cropMode = "hands", direct = false } = opts;
  const boxOpts = { pad: opts.pad ?? (cropMode === "arms" ? 0.6 : 0.35), minSide: opts.minSide ?? (cropMode === "arms" ? 0.25 : 0.2) };
  const video = await openVideo(url);
  const [handDetector, bodyDetector] = await Promise.all([cropMode === "hands" ? createHandDetector() : Promise.resolve(null), createBodyDetector()]);
  try {
    const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const frame = document.createElement("canvas");
    frame.width = w; frame.height = h;
    const fctx = frame.getContext("2d", { willReadFrequently: true })!;
    const crop = document.createElement("canvas");
    crop.width = CROP_SIZE; crop.height = CROP_SIZE;
    const cctx = crop.getContext("2d", { willReadFrequently: true })!;

    const dt = 1 / fps;
    const total = Math.max(1, Math.floor(video.duration / dt));
    const samples: Sample[] = [];
    let lastBox: ReturnType<typeof handsBox> = null;
    const started = performance.now();
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new DOMException("Análisis cancelado.", "AbortError");
      const t = i * dt;
      await seek(video, t);
      fctx.drawImage(video, 0, 0, w, h);
      const ts = Math.round(t * 1000) + 1;
      const body = bodyDetector?.detectForVideo(frame, ts).landmarks[0] ?? null;
      // Modo "arms": codos y muñecas visibles del cuerpo, como el entrenamiento.
      const hands = cropMode === "arms"
        ? (body ? [ARM_IDX.map((k) => body[k]).filter((p) => p && (p.visibility ?? 1) > 0.3)] : [])
        : handDetector?.detectForVideo(frame, ts).landmarks ?? [];
      const found = handsBox(hands, w, h, boxOpts);
      // Con codos y muñecas se conserva la última caja si la persona se pierde un momento (como el entrenamiento).
      if (found || cropMode === "hands") lastBox = found;
      const box = lastBox ?? centerBox(w, h);
      cctx.drawImage(frame, box.x, box.y, box.size, box.size, 0, 0, CROP_SIZE, CROP_SIZE);
      const vec = await embedder.embed(cctx.getImageData(0, 0, CROP_SIZE, CROP_SIZE), { direct });
      const sawHands = hands.some((h) => h.length > 0);
      // Puntos con 3 decimales: suficiente para dibujar y la biblioteca guarda menos.
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      const pose = {
        box: { x: r3(box.x / w), y: r3(box.y / h), w: r3(box.size / w), h: r3(box.size / h) },
        points: hands.map((hand) => hand.map((p) => ({ x: r3(p.x), y: r3(p.y) }))),
        ...(body ? { body: body.map((p) => ({ x: r3(p.x), y: r3(p.y), v: r3(p.visibility ?? 1) })) } : {}),
      };
      samples.push({ t, vec, hands: sawHands, pose });
      onFrame?.({ t, frame, box, points: hands, hands: sawHands });
      onProgress?.({ done: i + 1, total, msPerFrame: (performance.now() - started) / (i + 1) });
    }
    return samples;
  } finally {
    handDetector?.close();
    bodyDetector?.close();
    video.removeAttribute("src");
    video.load();
  }
}
