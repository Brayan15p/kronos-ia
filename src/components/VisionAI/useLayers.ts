/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Qué capas se dibujan sobre el video. Se recuerdan entre visitas.
import { useEffect, useState } from "react";

export type LayerId = "hands" | "zone" | "step" | "timeline" | "alerts" | "cycle" | "totals";
export type Layers = Record<LayerId, boolean>;
export const ALL_LAYERS: Layers = { hands: true, zone: true, step: true, timeline: true, alerts: true, cycle: true, totals: true };

const LAYERS_KEY = "kronos.vision.layers";
/** Capas encendidas, recordadas entre visitas. */
export function useLayers(): [Layers, (id: LayerId) => void, (on: boolean) => void] {
  const [layers, setLayers] = useState<Layers>(() => {
    try { return { ...ALL_LAYERS, ...JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "{}") }; } catch { return ALL_LAYERS; }
  });
  useEffect(() => { try { localStorage.setItem(LAYERS_KEY, JSON.stringify(layers)); } catch { /* modo privado */ } }, [layers]);
  return [
    layers,
    (id) => setLayers((l) => ({ ...l, [id]: !l[id] })),
    (on) => setLayers(Object.fromEntries(Object.keys(ALL_LAYERS).map((k) => [k, on])) as Layers),
  ];
}

