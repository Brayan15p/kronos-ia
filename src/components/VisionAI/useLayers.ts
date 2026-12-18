/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Qué capas se dibujan sobre el video. Se recuerdan entre visitas.
import { useEffect, useState } from "react";

export type LayerId = "hands" | "body" | "trails" | "zone" | "step" | "structure" | "timeline" | "alerts" | "cycle" | "totals" | "motion" | "heat";
export type Layers = Record<LayerId, boolean>;
export const ALL_LAYERS: Layers = {
  hands: true, body: true, trails: true, zone: true, step: true, structure: true, timeline: true, alerts: true, cycle: true, totals: true, motion: true, heat: true,
};
/** Al entrar por primera vez: el mapa de calor apagado, para no tapar el video. */
const DEFAULT_LAYERS: Layers = { ...ALL_LAYERS, heat: false };

const LAYERS_KEY = "kronos.vision.layers";
/** Capas encendidas, recordadas entre visitas. */
export function useLayers(): [Layers, (id: LayerId) => void, (on: boolean) => void] {
  const [layers, setLayers] = useState<Layers>(() => {
    try { return { ...DEFAULT_LAYERS, ...JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "{}") }; } catch { return DEFAULT_LAYERS; }
  });
  useEffect(() => { try { localStorage.setItem(LAYERS_KEY, JSON.stringify(layers)); } catch { /* modo privado */ } }, [layers]);
  return [
    layers,
    (id) => setLayers((l) => ({ ...l, [id]: !l[id] })),
    (on) => setLayers(Object.fromEntries(Object.keys(ALL_LAYERS).map((k) => [k, on])) as Layers),
  ];
}

