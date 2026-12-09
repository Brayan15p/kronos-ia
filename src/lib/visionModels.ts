/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Catálogo de modelos para probar en Vision AI. Es general: cualquier modelo exportado con
// `python -m kronos_ai.cli export-web` (un JSON con la cabeza en ONNX y cómo preparar el video) se
// carga aquí y queda guardado en el navegador (IndexedDB). Además está el modo «por referencia»,
// que funciona sin entrenar: el usuario marca los pasos de un ensamble y Kronos reconoce el resto.

export const MODEL_SCHEMA = "kronos-vision-modelo/1";

export type ModelFeatures = {
  backbone: string; output: "pooler"; normalize: "imagenet"; resize: "direct";
  crop: number; crop_source: "pose_elbows_wrists" | "hands"; pad: number; min_side: number;
  fps: number; window_s: number; stride_s: number; num_frames: number; pool: "mean+delta" | "mean";
};

export type TrainedModel = {
  schema: typeof MODEL_SCHEMA; id: string; nombre: string; version: string;
  furniture: string[]; encoder: string; head: string; multitask: boolean;
  classes: { id: string; es: string }[];
  features: ModelFeatures;
  abstention_threshold: number;
  test_metrics: Record<string, number | null>;
  provenance: string; license: string;
  onnx_base64: string;
};

export type ModelOption =
  | { kind: "reference"; id: "referencia"; nombre: string; descripcion: string }
  | { kind: "trained"; id: string; nombre: string; descripcion: string; model: TrainedModel };

export const REFERENCE_MODEL: ModelOption = {
  kind: "reference", id: "referencia",
  nombre: "Por referencia (sin entrenar)",
  descripcion: "DINOv2 en las manos. Marcas los pasos de un ensamble y Kronos reconoce los demás por parecido. Sirve para cualquier tarea, también la silla.",
};

const SUPPORTED_BACKBONES = new Set(["Xenova/dinov2-small"]);

/** Valida un archivo de modelo. Lanza un error con un mensaje claro si no se puede usar. */
export function parseModel(text: string): TrainedModel {
  let d: Partial<TrainedModel>;
  try {
    d = JSON.parse(text);
  } catch {
    throw new Error("El archivo no es JSON válido.");
  }
  if (d?.schema !== MODEL_SCHEMA) throw new Error("No es un modelo de Kronos (falta schema kronos-vision-modelo/1).");
  if (!d.onnx_base64 || !Array.isArray(d.classes) || !d.classes.length || !d.features) {
    throw new Error("El modelo está incompleto: faltan los pesos, las clases o cómo preparar el video.");
  }
  if (!SUPPORTED_BACKBONES.has(d.features.backbone)) {
    throw new Error(`El encoder «${d.features.backbone}» todavía no corre en el navegador.`);
  }
  return d as TrainedModel;
}

export function toOption(m: TrainedModel): ModelOption {
  const f1 = m.test_metrics?.["f1@50"];
  return {
    kind: "trained", id: m.id, nombre: m.nombre, model: m,
    descripcion: `${m.classes.length} acciones · entrenado con ${m.furniture.join(", ") || "IKEA ASM"}${f1 != null ? ` · F1@50 ${f1.toFixed(1)} en test` : ""}`,
  };
}

/** Modelos compatibles con lo que se va a ensamblar: los entrenados con ese mueble y siempre «por referencia». */
export function modelsFor(furniture: string, trained: TrainedModel[]): ModelOption[] {
  const fit = trained.filter((m) => m.furniture.includes(furniture));
  return [...fit.map(toOption), REFERENCE_MODEL];
}

// ── Almacenamiento local (IndexedDB: los modelos pesan unos MB, más de lo que cabe en localStorage) ──
const DB = "kronos-vision";
const STORE = "modelos";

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

export const listStoredModels = () => tx<TrainedModel[]>("readonly", (s) => s.getAll() as IDBRequest<TrainedModel[]>);
export const storeModel = (m: TrainedModel) => tx("readwrite", (s) => s.put(m));
export const deleteModel = (id: string) => tx("readwrite", (s) => s.delete(id));
