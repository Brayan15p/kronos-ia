/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Recorre un video grabado a un ritmo fijo, encuentra las manos con MediaPipe, recorta esa zona
// y pide su vector al worker de visión. Todo en el navegador: el video no se sube a ningún lado.
import { handsBox, centerBox, type NormPoint } from "./handCrop";
import type { Embedder } from "./embedder";
import type { Sample } from "./operationMemory";

const WASM_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
/** Lado del recorte que recibe DINOv2 (su procesador lo lleva a 224 × 224). */
export const CROP_SIZE = 224;
/** Ancho máximo del cuadro para buscar manos: suficiente para MediaPipe y más rápido. */
const MAX_FRAME_WIDTH = 640;

export interface SampleProgress { done: number; total: number; msPerFrame: number }

export interface SampleOptions {
  fps?: number;
  signal?: AbortSignal;
  onProgress?: (p: SampleProgress) => void;
}

type HandDetector = { detectForVideo(frame: HTMLCanvasElement, ts: number): { landmarks: NormPoint[][] }; close(): void };

/** Detector de manos de MediaPipe; null si no se pudo cargar (sin red, navegador antiguo). */
async function createHandDetector(): Promise<HandDetector | null> {
  try {
    const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_CDN);
    const make = (delegate: "GPU" | "CPU") => HandLandmarker.createFromOptions(fileset, {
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
  return video;
}

/** Muestrea el video a `fps` cuadros por segundo y devuelve un vector por instante. */
export async function sampleVideo(url: string, embedder: Embedder, opts: SampleOptions = {}): Promise<Sample[]> {
  const { fps = 2, signal, onProgress } = opts;
  const video = await openVideo(url);
  const detector = await createHandDetector();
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
    const started = performance.now();
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new DOMException("Análisis cancelado.", "AbortError");
      const t = i * dt;
      await seek(video, t);
      fctx.drawImage(video, 0, 0, w, h);
      const hands = detector?.detectForVideo(frame, Math.round(t * 1000) + 1).landmarks ?? [];
      const box = handsBox(hands, w, h) ?? centerBox(w, h);
      cctx.drawImage(frame, box.x, box.y, box.size, box.size, 0, 0, CROP_SIZE, CROP_SIZE);
      const vec = await embedder.embed(cctx.getImageData(0, 0, CROP_SIZE, CROP_SIZE));
      samples.push({ t, vec, hands: hands.length > 0 });
      onProgress?.({ done: i + 1, total, msPerFrame: (performance.now() - started) / (i + 1) });
    }
    return samples;
  } finally {
    detector?.close();
    video.removeAttribute("src");
    video.load();
  }
}
