/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Worker de visión: convierte recortes de la zona de las manos en vectores con DINOv2-small
// (Apache-2.0, pesos abiertos en Hugging Face). Corre en WebGPU si el navegador lo tiene y, si no,
// en WASM. Todo ocurre en el dispositivo: las imágenes nunca salen de él. Los pesos se descargan
// una vez y quedan en la caché del navegador.
import { AutoImageProcessor, AutoModel, RawImage, env, type DataType, type DeviceType } from "@huggingface/transformers";

export const MODEL_ID = "Xenova/dinov2-small";

type InMsg =
  | { type: "init" }
  | { type: "embed"; id: number; data: ArrayBuffer; width: number; height: number };

type Loaded = {
  processor: Awaited<ReturnType<typeof AutoImageProcessor.from_pretrained>>;
  model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
};

env.allowLocalModels = false;
let loading: Promise<Loaded> | null = null;

async function pickBackend(): Promise<{ device: DeviceType; dtype: DataType }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (gpu) {
    try {
      const adapter = await gpu.requestAdapter();
      if (adapter) return { device: "webgpu", dtype: adapter.features.has("shader-f16") ? "fp16" : "fp32" };
    } catch { /* sin WebGPU utilizable: se usa WASM */ }
  }
  return { device: "wasm", dtype: "q8" };
}

async function load(): Promise<Loaded> {
  const { device, dtype } = await pickBackend();
  const progress_callback = (p: { status: string; file?: string; progress?: number }) => {
    if (p.status === "progress") self.postMessage({ type: "progress", file: p.file, progress: p.progress ?? 0 });
  };
  const processor = await AutoImageProcessor.from_pretrained(MODEL_ID);
  const model = await AutoModel.from_pretrained(MODEL_ID, { device, dtype, progress_callback });
  self.postMessage({ type: "ready", device, dtype });
  return { processor, model };
}

self.onmessage = async (e: MessageEvent<InMsg>) => {
  const msg = e.data;
  try {
    loading ??= load();
    const { processor, model } = await loading;
    if (msg.type !== "embed") return;
    const image = new RawImage(new Uint8ClampedArray(msg.data), msg.width, msg.height, 4).rgb();
    const inputs = await processor(image);
    const out = await model(inputs);
    // DINOv2: pooler_output = token CLS normalizado (384 valores en la versión small).
    const tensor = out.pooler_output ?? out.last_hidden_state;
    const dim = tensor.dims[tensor.dims.length - 1];
    const vec = new Float32Array((tensor.data as Float32Array).slice(0, dim));
    self.postMessage({ type: "vec", id: msg.id, vec }, { transfer: [vec.buffer] });
  } catch (err) {
    loading = msg.type === "init" ? null : loading;
    self.postMessage({ type: "error", id: msg.type === "embed" ? msg.id : undefined, message: String((err as Error)?.message ?? err) });
  }
};
