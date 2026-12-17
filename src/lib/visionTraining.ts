/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Vision AI = entrenar un modelo que reconoce, en video, cómo se arma correctamente cada mueble
// (IKEA ASM). Aquí viven el catálogo de muebles y modelos, los resultados ya verificados del piloto
// y la lectura del archivo de resultados que produce `python -m kronos_ai.report` en Kaggle/Colab.

export type Furniture = {
  id: string;
  nombre: string;
  /** Ensambles grabados en IKEA ASM por split oficial (cada uno con 3 cámaras). */
  train: number;
  test: number;
  acciones: number;
  gbDev3: number;
  disponible: boolean;
  nota?: string;
};

/** Verificado contra action_annotations.zip (gt_segments.json, v1.3) el 2026-12-08. */
export const FURNITURE: Furniture[] = [
  { id: "Lack_Side_Table", nombre: "Mesa auxiliar LACK", train: 65, test: 30, acciones: 14, gbDev3: 16.8, disponible: true,
    nota: "Piloto entrenado y evaluado (2026-12-04)." },
  { id: "Lack_Coffee_Table", nombre: "Mesa de centro LACK", train: 66, test: 29, acciones: 18, gbDev3: 22.0, disponible: true },
  { id: "Lack_TV_Bench", nombre: "Mueble de TV LACK", train: 62, test: 29, acciones: 18, gbDev3: 18.3, disponible: true },
  { id: "Kallax_Shelf_Drawer", nombre: "Cajonera KALLAX", train: 61, test: 29, acciones: 17, gbDev3: 11.2, disponible: true },
  { id: "silla", nombre: "Silla", train: 0, test: 0, acciones: 0, gbDev3: 0, disponible: false,
    nota: "IKEA ASM no incluye sillas. Hay que grabar y anotar video propio (o sumar otro dataset)." },
];

/** Notebooks de entrenamiento (GPU gratis), abiertos directo desde GitHub: nada que subir a mano. */
const NOTEBOOKS = "Brayan15p/kronos-ia/blob/main/ai/notebooks";
export const TRAIN_LINKS = {
  kaggle: `https://www.kaggle.com/kernels/welcome?src=https://github.com/${NOTEBOOKS}/kaggle_training.ipynb`,
  colab: `https://colab.research.google.com/github/${NOTEBOOKS}/colab_training.ipynb`,
  hfToken: "https://huggingface.co/settings/tokens/new?tokenType=write&description=Kronos%20IA%20(Kaggle%2FColab)",
  /** Clave opcional de Weights & Biases (secreto WANDB_API_KEY) para ver las curvas en vivo desde el celular. */
  wandbKey: "https://wandb.ai/authorize",
  wandbLive: "https://wandb.ai/home",
};

/** Corrida del notebook que entrena el mueble (la mesa auxiliar tiene la suya; el resto va en la de los 4). */
export const runFor = (furniture: string) => (furniture === "Lack_Side_Table" ? "piloto" : "todos_los_muebles_dev3");

export type ModelInfo = { id: string; nombre: string; tipo: string; licencia: string; comercial: boolean };

export const ENCODERS: ModelInfo[] = [
  { id: "r3d_18", nombre: "R3D-18", tipo: "Video 3D (Kinetics-400)", licencia: "BSD-3", comercial: true },
  { id: "videomae", nombre: "VideoMAE-base", tipo: "Video (Kinetics-400)", licencia: "CC BY-NC 4.0", comercial: false },
  { id: "dinov2", nombre: "DINOv2-small", tipo: "Imagen, cuadro completo", licencia: "Apache-2.0", comercial: true },
  { id: "hands_dino", nombre: "DINOv2 en las manos", tipo: "Imagen, recorte de manos (foveado)", licencia: "Apache-2.0 + BSD-3", comercial: true },
];

export const HEADS: ModelInfo[] = [
  { id: "linear", nombre: "Lineal", tipo: "Clasifica cada ventana de 2 s", licencia: "propio", comercial: true },
  { id: "mstcn", nombre: "MS-TCN++", tipo: "Segmentación temporal (secuencia completa)", licencia: "propio", comercial: true },
  { id: "mstcn_mt", nombre: "MS-TCN++ multitarea", tipo: "Acción + verbo + objeto", licencia: "propio", comercial: true },
];

export type BaselineRow = {
  experimento: string; encoder: string; head: string; semillas: number;
  exactitud: number; f1macro: number; f1_25: number; f1_50: number; edit: number; f1_50_sd?: number;
};

/** Test oficial del piloto (Lack_Side_Table, dev3: 11 train / 3 val / 6 test). Fuente: docs/AI_EXPERIMENTS.md. */
export const BASELINE: BaselineRow[] = [
  { experimento: "R3D-18 + lineal", encoder: "r3d_18", head: "linear", semillas: 1, exactitud: 75.7, f1macro: 27, f1_25: 39.1, f1_50: 29.9, edit: 42.1 },
  { experimento: "R3D-18 + MS-TCN++", encoder: "r3d_18", head: "mstcn", semillas: 1, exactitud: 78.3, f1macro: 36, f1_25: 58.9, f1_50: 46.5, edit: 70.6 },
  { experimento: "VideoMAE + lineal", encoder: "videomae", head: "linear", semillas: 1, exactitud: 77.9, f1macro: 33, f1_25: 60.5, f1_50: 47.3, edit: 53.9 },
  { experimento: "VideoMAE + MS-TCN++", encoder: "videomae", head: "mstcn", semillas: 3, exactitud: 82.2, f1macro: 41.6, f1_25: 79.8, f1_50: 66.8, f1_50_sd: 4.9, edit: 74.3 },
  { experimento: "DINOv2 + MS-TCN++ multitarea", encoder: "dinov2", head: "mstcn_mt", semillas: 3, exactitud: 76.3, f1macro: 33.5, f1_25: 58.5, f1_50: 43.5, f1_50_sd: 2.7, edit: 62.5 },
  { experimento: "Esqueleto + MS-TCN++ multitarea", encoder: "pose", head: "mstcn_mt", semillas: 3, exactitud: 75.1, f1macro: 35.7, f1_25: 58.8, f1_50: 44.8, f1_50_sd: 3.3, edit: 67.9 },
  { experimento: "DINOv2 en las manos + MS-TCN++ multitarea", encoder: "hands_dino", head: "mstcn_mt", semillas: 3, exactitud: 80.0, f1macro: 38.7, f1_25: 72.4, f1_50: 58.2, f1_50_sd: 3.8, edit: 72.5 },
  { experimento: "VideoMAE + DINOv2 + manos + esqueleto", encoder: "fusion", head: "mstcn_mt", semillas: 3, exactitud: 83.4, f1macro: 45.3, f1_25: 79.3, f1_50: 65.3, f1_50_sd: 5.5, edit: 74.8 },
];

export type Target = { metric: string; op: ">=" | "<=" | "between"; threshold: number | [number, number]; why: string };

/** Mismas metas que ai/kronos_ai/report.py (SUCCESS_TARGETS). */
export const TARGETS: Target[] = [
  { metric: "f1@50", op: ">=", threshold: 60, why: "operaciones bien encontradas y bien cortadas" },
  { metric: "edit", op: ">=", threshold: 70, why: "el orden de las operaciones es el correcto" },
  { metric: "boundary_hit_rate_1s", op: ">=", threshold: 70, why: "el corte cae a ±1 s del real" },
  { metric: "oversegmentation_ratio", op: "between", threshold: [0.8, 1.25], why: "ni parte operaciones ni las junta" },
  { metric: "cycle_time_pct_error_mean", op: "<=", threshold: 10, why: "tiempo de ciclo con error ≤ 10 %" },
  { metric: "operation_time_pct_error_median", op: "<=", threshold: 15, why: "tiempo por operación con error ≤ 15 %" },
  { metric: "ece", op: "<=", threshold: 0.1, why: "la confianza que muestra es creíble" },
];

export function passes(value: number | null | undefined, t: Target): boolean | null {
  if (value == null || Number.isNaN(value)) return null;
  if (t.op === "between") {
    const [lo, hi] = t.threshold as [number, number];
    return value >= lo && value <= hi;
  }
  return t.op === ">=" ? value >= (t.threshold as number) : value <= (t.threshold as number);
}

export type EpochRow = {
  epoch: number; lr?: number; loss: number; val_loss?: number | null;
  train_acc?: number | null; val_acc: number; "val_f1@25"?: number; "val_f1@50"?: number; val_edit?: number;
};

export type Experiment = {
  id: string; encoder: string; head: string; status: "ejecutado" | "no_ejecutado";
  furniture?: string | string[]; n_videos?: Record<string, number>;
  epochs_run?: number; best_epoch?: number | null; train_seconds?: number;
  lr_initial?: number; lr_final?: number; scheduler?: string;
  test?: Record<string, number | null>;
  history?: EpochRow[];
};

export type ResultsFile = { schema: string; run: string; generated_at: string; experiments: Experiment[] };

/** Valida el archivo kronos_vision_resultados.json. Lanza un error con un mensaje claro si no lo es. */
export function parseResults(text: string): ResultsFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("El archivo no es JSON válido.");
  }
  const d = data as Partial<ResultsFile>;
  if (d?.schema !== "kronos-vision-resultados/1" || !Array.isArray(d.experiments)) {
    throw new Error("No es un archivo de resultados de Kronos (falta schema kronos-vision-resultados/1).");
  }
  return d as ResultsFile;
}

export const RESULTS_STORAGE_KEY = "kronos.vision.resultados";
