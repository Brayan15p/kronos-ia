/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Cliente del worker de visión (src/workers/embedder.worker.ts): una promesa por recorte.

export interface EmbedderInfo { device: string; dtype: string }
export type DownloadProgress = (file: string, percent: number) => void;

type OutMsg =
  | { type: "ready"; device: string; dtype: string }
  | { type: "progress"; file?: string; progress: number }
  | { type: "vec"; id: number; vec: Float32Array }
  | { type: "error"; id?: number; message: string };

export class Embedder {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: Float32Array) => void; reject: (e: Error) => void }>();
  private ready: Promise<EmbedderInfo>;

  constructor(onProgress?: DownloadProgress) {
    this.worker = new Worker(new URL("../../workers/embedder.worker.ts", import.meta.url), { type: "module" });
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = (e: MessageEvent<OutMsg>) => {
        const m = e.data;
        if (m.type === "ready") resolve({ device: m.device, dtype: m.dtype });
        else if (m.type === "progress") onProgress?.(m.file ?? "", m.progress);
        else if (m.type === "vec") { this.pending.get(m.id)?.resolve(m.vec); this.pending.delete(m.id); }
        else if (m.type === "error") {
          const err = new Error(m.message);
          if (m.id === undefined) reject(err);
          else { this.pending.get(m.id)?.reject(err); this.pending.delete(m.id); }
        }
      };
      this.worker.onerror = (e) => reject(new Error(e.message || "No se pudo iniciar el worker de visión."));
    });
    this.worker.postMessage({ type: "init" });
  }

  /** Espera a que el modelo esté descargado y listo; dice si corre en WebGPU o WASM. */
  init(): Promise<EmbedderInfo> {
    return this.ready;
  }

  /** Vector de un recorte RGBA (normalmente 224 × 224). */
  async embed(image: ImageData, opts: { direct?: boolean } = {}): Promise<Float32Array> {
    await this.ready;
    const id = this.nextId++;
    const data = image.data.slice().buffer;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: "embed", id, data, width: image.width, height: image.height, direct: opts.direct }, [data]);
    });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.forEach((p) => p.reject(new Error("Análisis cancelado.")));
    this.pending.clear();
  }
}
