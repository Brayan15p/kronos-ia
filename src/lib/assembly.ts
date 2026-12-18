/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Estructura del objeto que se ensambla: sus partes, cuántas lleva, cómo se dibujan (vista superior)
// y qué paso monta cada una. Con eso, a cada instante del video se sabe qué partes ya están puestas,
// cuál se está montando y cuáles faltan. Cada producto trae también su video de prueba, si lo hay.

/** Figura de una pieza en la vista superior (viewBox 0 0 100 64). */
export type Shape =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r?: number }
  | { kind: "circle"; cx: number; cy: number; r: number };

export interface PartDef {
  id: string;
  nombre: string;
  /** Una figura por unidad: la cantidad es el número de figuras. */
  shapes: Shape[];
  /** Pieza base: ya está desde el inicio (el tablero sobre el que se monta todo). */
  base?: boolean;
  /** Se monta toda junta en un solo paso (p. ej. «Insertar pasadores»): un paso completa todas las unidades. */
  batch?: boolean;
  /** Palabras (en minúscula y sin tildes) que la nombran en los pasos. */
  words: string[];
}

export interface DemoVideo { video: string; truth: string; nombre: string }

export interface Product { id: string; nombre: string; parts: PartDef[]; demo?: DemoVideo }

const legs = (x0: number, y0: number, x1: number, y1: number, r = 4.5): Shape[] => [
  { kind: "circle", cx: x0, cy: y0, r }, { kind: "circle", cx: x1, cy: y0, r },
  { kind: "circle", cx: x1, cy: y1, r }, { kind: "circle", cx: x0, cy: y1, r },
];

const LEG_WORDS = ["pata"];
export const PRODUCTS: Record<string, Product> = {
  Lack_Side_Table: {
    id: "Lack_Side_Table", nombre: "Mesa auxiliar LACK",
    parts: [
      { id: "top", nombre: "Tablero", base: true, words: ["tablero", "mesa"], shapes: [{ kind: "rect", x: 22, y: 4, w: 56, h: 56, r: 2 }] },
      { id: "leg", nombre: "Patas", words: LEG_WORDS, shapes: legs(28, 10, 72, 54) },
    ],
    demo: { video: "/demo/ikea_asm_lack_side_table_0024.mp4", truth: "/demo/ikea_asm_lack_side_table_0024.json", nombre: "Mesa auxiliar LACK · IKEA ASM 0024" },
  },
  Lack_Coffee_Table: {
    id: "Lack_Coffee_Table", nombre: "Mesa de centro LACK",
    parts: [
      { id: "top", nombre: "Tablero", base: true, words: ["tablero", "mesa"], shapes: [{ kind: "rect", x: 6, y: 6, w: 88, h: 52, r: 2 }] },
      { id: "shelf", nombre: "Repisa", words: ["repisa"], shapes: [{ kind: "rect", x: 18, y: 16, w: 64, h: 32, r: 1 }] },
      { id: "leg", nombre: "Patas", words: LEG_WORDS, shapes: legs(12, 12, 88, 52) },
    ],
  },
  Lack_TV_Bench: {
    id: "Lack_TV_Bench", nombre: "Mueble de TV LACK",
    parts: [
      { id: "top", nombre: "Tablero", base: true, words: ["tablero", "mesa"], shapes: [{ kind: "rect", x: 2, y: 16, w: 96, h: 32, r: 2 }] },
      { id: "shelf", nombre: "Repisa", words: ["repisa"], shapes: [{ kind: "rect", x: 12, y: 22, w: 76, h: 20, r: 1 }] },
      { id: "leg", nombre: "Patas", words: LEG_WORDS, shapes: legs(7, 21, 93, 43, 4) },
    ],
  },
  Kallax_Shelf_Drawer: {
    id: "Kallax_Shelf_Drawer", nombre: "Cajonera KALLAX",
    parts: [
      { id: "front", nombre: "Panel frontal", base: true, words: ["panel frontal", "frente"], shapes: [{ kind: "rect", x: 16, y: 52, w: 68, h: 7 }] },
      { id: "pin", nombre: "Pasadores", batch: true, words: ["pasador", "espiga"], shapes: [
        { kind: "circle", cx: 24, cy: 49, r: 2 }, { kind: "circle", cx: 76, cy: 49, r: 2 },
        { kind: "circle", cx: 24, cy: 12, r: 2 }, { kind: "circle", cx: 76, cy: 12, r: 2 }] },
      { id: "side", nombre: "Paneles laterales", words: ["panel lateral", "lateral"], shapes: [
        { kind: "rect", x: 16, y: 6, w: 6, h: 46 }, { kind: "rect", x: 78, y: 6, w: 6, h: 46 }] },
      { id: "bottom", nombre: "Fondo", words: ["fondo", "panel inferior"], shapes: [{ kind: "rect", x: 23, y: 9, w: 54, h: 41 }] },
      { id: "back", nombre: "Panel trasero", words: ["panel trasero", "trasero"], shapes: [{ kind: "rect", x: 16, y: 2, w: 68, h: 5 }] },
    ],
  },
  silla: {
    id: "silla", nombre: "Silla",
    parts: [
      { id: "seat", nombre: "Asiento", base: true, words: ["asiento"], shapes: [{ kind: "rect", x: 26, y: 10, w: 48, h: 48, r: 3 }] },
      { id: "leg", nombre: "Patas", words: LEG_WORDS, shapes: legs(31, 15, 69, 53) },
      { id: "back", nombre: "Respaldo", words: ["respaldo"], shapes: [{ kind: "rect", x: 24, y: 4, w: 52, h: 6, r: 2 }] },
      { id: "screw", nombre: "Tornillos", words: ["tornillo"], shapes: [
        { kind: "circle", cx: 38, cy: 22, r: 1.6 }, { kind: "circle", cx: 62, cy: 22, r: 1.6 },
        { kind: "circle", cx: 62, cy: 46, r: 1.6 }, { kind: "circle", cx: 38, cy: 46, r: 1.6 }] },
    ],
  },
};

export type StepRole = "install" | "adjust" | "take" | "flip" | "other";
const ROLE_WORDS: [StepRole, string[]][] = [
  ["install", ["enroscar", "fijar", "deslizar", "insertar", "atornillar", "montar", "colocar", "encajar", "ensamblar"]],
  ["adjust", ["apretar", "alinear", "ajustar"]],
  ["take", ["tomar", "bajar", "agarrar", "coger"]],
  ["flip", ["voltear", "girar", "empujar", "poner", "rotar"]],
];

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Qué parte toca un paso y qué hace con ella, leyendo su nombre («Enroscar pata (girar)» → pata, montar). */
export function readStep(product: Product, stepName: string): { part: string | null; role: StepRole } {
  const s = plain(stepName);
  // Primero los nombres más largos: «panel lateral» antes que «panel».
  const byLength = product.parts.flatMap((p) => p.words.map((w) => [p.id, w] as const)).sort((a, b) => b[1].length - a[1].length);
  const part = byLength.find(([, w]) => s.includes(w))?.[0] ?? null;
  const role = ROLE_WORDS.find(([, ws]) => ws.some((w) => s.includes(w)))?.[0] ?? "other";
  return { part, role };
}

export interface PartState { id: string; nombre: string; total: number; done: number; base: boolean; active: boolean }

/**
 * Estado del ensamble en el instante t: cuántas unidades de cada parte ya se montaron (cada tramo
 * de «montar» terminado suma una) y cuál se está tocando ahora.
 */
export function assemblyAt(product: Product, spans: { start: number; end: number; label: string; es: string }[], t: number): PartState[] {
  const done = new Map<string, number>();
  let active: string | null = null;
  for (const s of spans) {
    if (s.label === "NA" || s.start > t) continue;
    const { part, role } = readStep(product, s.es);
    if (!part) continue;
    if (t < s.end) { active = part; continue; }
    if (role === "install") {
      const def = product.parts.find((p) => p.id === part);
      done.set(part, def?.batch ? def.shapes.length : (done.get(part) ?? 0) + 1);
    }
  }
  return product.parts.map((p) => ({
    id: p.id, nombre: p.nombre, total: p.shapes.length, base: !!p.base, active: active === p.id,
    done: p.base ? p.shapes.length : Math.min(p.shapes.length, done.get(p.id) ?? 0),
  }));
}

/** Avance del ensamble: unidades montadas sobre el total, sin contar la pieza base. */
export function assemblyProgress(state: PartState[]): number {
  const parts = state.filter((p) => !p.base);
  const total = parts.reduce((a, p) => a + p.total, 0);
  return total ? parts.reduce((a, p) => a + p.done, 0) / total : 0;
}
