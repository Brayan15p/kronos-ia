/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Seguimiento del movimiento del operario a partir del cuerpo que detecta MediaPipe Pose:
// trayectoria de cada muñeca, distancia recorrida, velocidad, tiempo en movimiento y zonas de trabajo.
// Todo en unidades de la imagen; para pasar a centímetros se usa el ancho de hombros como regla
// (≈ 40 cm en un adulto), así que las distancias son aproximadas y sirven para comparar, no para auditar.

export interface BodyPoint { x: number; y: number; v: number }
export interface MotionSample { t: number; pose?: { body?: BodyPoint[] } }
export type Hand = "l" | "r";
export interface TrackPoint { t: number; l?: { x: number; y: number }; r?: { x: number; y: number } }

/** Índices de MediaPipe Pose. */
export const POSE = { lShoulder: 11, rShoulder: 12, lWrist: 15, rWrist: 16 } as const;
/** Ancho de hombros que se toma como regla (cm). */
export const SHOULDER_CM = 40;
const MIN_VIS = 0.5;
/** Entre muestras más separadas que esto no se suma distancia: la persona salió de cuadro. */
const MAX_GAP_S = 1.01;
/** Desplazamientos menores que esto (cm) son temblor del detector, no movimiento. */
const NOISE_CM = 1.5;
/** Por encima de esta velocidad (cm/s) se cuenta como "en movimiento". */
export const MOVING_CM_S = 10;

const seen = (p: BodyPoint | undefined) => (p && p.v >= MIN_VIS ? p : undefined);

/**
 * Trayectoria de las dos muñecas, en unidades donde el alto del cuadro vale 1 (x se multiplica por
 * la relación de aspecto para que las distancias no se deformen).
 */
export function wristTrack(samples: MotionSample[], aspect: number): TrackPoint[] {
  return samples.map((s) => {
    const b = s.pose?.body;
    const l = seen(b?.[POSE.lWrist]), r = seen(b?.[POSE.rWrist]);
    return { t: s.t, l: l && { x: l.x * aspect, y: l.y }, r: r && { x: r.x * aspect, y: r.y } };
  });
}

/** Ancho de hombros típico del video (mediana), en las mismas unidades que `wristTrack`. null si no hay cuerpo. */
export function shoulderWidth(samples: MotionSample[], aspect: number): number | null {
  const w: number[] = [];
  for (const s of samples) {
    const b = s.pose?.body;
    const a = seen(b?.[POSE.lShoulder]), c = seen(b?.[POSE.rShoulder]);
    if (a && c) w.push(Math.hypot((a.x - c.x) * aspect, a.y - c.y));
  }
  if (!w.length) return null;
  w.sort((x, y) => x - y);
  const m = w[w.length >> 1];
  return m > 0.01 ? m : null;
}

export interface Leg { t0: number; t1: number; hand: Hand; cm: number }

/** Tramos entre muestras consecutivas con la muñeca visible, ya en cm y sin el temblor del detector. */
export function legs(track: TrackPoint[], unitsPerShoulder: number): Leg[] {
  const k = SHOULDER_CM / unitsPerShoulder;
  const out: Leg[] = [];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    if (b.t - a.t > MAX_GAP_S) continue;
    for (const hand of ["l", "r"] as const) {
      const p = a[hand], q = b[hand];
      if (!p || !q) continue;
      const cm = Math.hypot(q.x - p.x, q.y - p.y) * k;
      out.push({ t0: a.t, t1: b.t, hand, cm: cm < NOISE_CM ? 0 : cm });
    }
  }
  return out;
}

export interface MotionSummary {
  /** cm recorridos por cada mano hasta t. */
  left: number; right: number;
  /** Velocidad de la mano más rápida en el último segundo (cm/s). */
  speed: number;
  /** Fracción del tiempo con seguimiento en que alguna mano se movía. */
  moving: number;
}

/** Resumen del movimiento hasta el instante t. */
export function motionUntil(all: Leg[], t = Infinity): MotionSummary {
  let left = 0, right = 0, tracked = 0, movingT = 0;
  const byInterval = new Map<number, { dt: number; fast: boolean }>();
  for (const g of all) {
    if (g.t1 > t) break;
    if (g.hand === "l") left += g.cm; else right += g.cm;
    const dt = g.t1 - g.t0;
    const cur = byInterval.get(g.t0) ?? { dt, fast: false };
    cur.fast ||= g.cm / dt >= MOVING_CM_S;
    byInterval.set(g.t0, cur);
  }
  for (const v of byInterval.values()) { tracked += v.dt; if (v.fast) movingT += v.dt; }
  let speed = 0;
  for (const g of all) if (g.t1 <= t && g.t1 > t - 1.01) speed = Math.max(speed, g.cm / (g.t1 - g.t0));
  return { left, right, speed, moving: tracked ? movingT / tracked : 0 };
}

/** cm que recorrieron las dos manos entre `start` y `end` (para cada paso). */
export function distanceBetween(all: Leg[], start: number, end: number): number {
  let cm = 0;
  for (const g of all) if (g.t0 >= start && g.t1 <= end) cm += g.cm;
  return cm;
}

/** Últimos `seconds` de la trayectoria de cada mano hasta t, para dibujar la estela. */
export function trailAt(track: TrackPoint[], t: number, seconds = 2): Record<Hand, { t: number; x: number; y: number }[]> {
  const out: Record<Hand, { t: number; x: number; y: number }[]> = { l: [], r: [] };
  for (const p of track) {
    if (p.t > t) break;
    if (p.t < t - seconds) continue;
    for (const h of ["l", "r"] as const) {
      const q = p[h];
      if (!q) { out[h] = []; continue; } // si se pierde, la estela se corta
      out[h].push({ t: p.t, x: q.x, y: q.y });
    }
  }
  return out;
}

/** Cuántas veces estuvo una muñeca en cada celda de una rejilla cols × rows (coordenadas 0–1). */
export function heatGrid(samples: MotionSample[], cols = 32, rows = 18): { cols: number; rows: number; cells: Float32Array; max: number } {
  const cells = new Float32Array(cols * rows);
  let max = 0;
  for (const s of samples) {
    const b = s.pose?.body;
    for (const i of [POSE.lWrist, POSE.rWrist]) {
      const p = seen(b?.[i]);
      if (!p || p.x < 0 || p.x >= 1 || p.y < 0 || p.y >= 1) continue;
      const k = Math.floor(p.y * rows) * cols + Math.floor(p.x * cols);
      cells[k] += 1; max = Math.max(max, cells[k]);
    }
  }
  return { cols, rows, cells, max };
}

/** "85 cm" o "3,2 m". */
export function fmtDistance(cm: number): string {
  return cm < 100 ? `${Math.round(cm)} cm` : `${(cm / 100).toFixed(1).replace(".", ",")} m`;
}
