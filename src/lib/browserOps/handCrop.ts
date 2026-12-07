/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Recorte de la zona de trabajo a partir de los puntos de las manos (MediaPipe).
// La foveación en las manos fue la mayor mejora medida en ai/ (F1@50 de 43,5 a 58,2 con DINOv2):
// mirar solo donde ocurre la operación quita fondo, otras personas e iluminación.

/** Punto normalizado de MediaPipe (0–1 respecto al ancho y alto del cuadro). */
export interface NormPoint { x: number; y: number }
/** Caja en píxeles, siempre cuadrada y dentro del cuadro. */
export interface Box { x: number; y: number; size: number }

export interface CropOptions {
  /** Margen alrededor de las manos, como fracción del lado de la caja que las contiene. */
  pad?: number;
  /** Lado mínimo como fracción del lado menor del cuadro (evita recortes diminutos). */
  minSide?: number;
}

/**
 * Caja cuadrada que contiene todas las manos detectadas, con margen, dentro del cuadro.
 * Devuelve null si no hay manos: el llamador decide usar el cuadro completo.
 */
export function handsBox(hands: NormPoint[][], width: number, height: number, opts: CropOptions = {}): Box | null {
  const { pad = 0.35, minSide = 0.2 } = opts;
  const pts = hands.flat().filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length || width <= 0 || height <= 0) return null;

  const xs = pts.map((p) => Math.min(Math.max(p.x, 0), 1) * width);
  const ys = pts.map((p) => Math.min(Math.max(p.y, 0), 1) * height);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const limit = Math.min(width, height);
  const raw = Math.max(x1 - x0, y1 - y0);
  const size = Math.round(Math.min(limit, Math.max(raw * (1 + 2 * pad), minSide * limit)));

  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const x = Math.round(Math.min(Math.max(cx - size / 2, 0), width - size));
  const y = Math.round(Math.min(Math.max(cy - size / 2, 0), height - size));
  return { x, y, size };
}

/** Caja cuadrada centrada del cuadro completo, para cuando no hay manos visibles. */
export function centerBox(width: number, height: number): Box {
  const size = Math.min(width, height);
  return { x: Math.round((width - size) / 2), y: Math.round((height - size) / 2), size };
}
