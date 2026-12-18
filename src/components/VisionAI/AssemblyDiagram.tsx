/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Dibujo del objeto que se ensambla, visto desde arriba: piezas puestas en color, la que se está
// montando parpadea y las que faltan van punteadas.
import React from "react";
import type { PartState, Product, Shape } from "@/lib/assembly";

const PART_COLORS = ["#94a3b8", "#22d3ee", "#a78bfa", "#34d399", "#fbbf24", "#f472b6"];

function ShapeEl({ s, ...props }: { s: Shape } & React.SVGProps<SVGRectElement & SVGCircleElement>) {
  return s.kind === "rect"
    ? <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r ?? 0} {...props} />
    : <circle cx={s.cx} cy={s.cy} r={s.r} {...props} />;
}

export const AssemblyDiagram: React.FC<{ product: Product; state: PartState[]; className?: string }> = ({ product, state, className }) => (
  <svg viewBox="0 0 100 64" className={className} role="img" aria-label={`Estructura de ${product.nombre}: ${state.map((p) => `${p.nombre} ${p.done} de ${p.total}`).join(", ")}`}>
    {product.parts.map((part, pi) => {
      const st = state.find((p) => p.id === part.id);
      const color = PART_COLORS[pi % PART_COLORS.length];
      return part.shapes.map((s, i) => {
        const placed = !!st && i < st.done;
        // La siguiente unidad de la parte que se está tocando es la que se monta ahora.
        const current = !!st && st.active && i === st.done;
        return (
          <ShapeEl key={`${part.id}-${i}`} s={s}
            fill={placed ? color : current ? `${color}55` : "transparent"}
            fillOpacity={part.base ? 0.35 : 1}
            stroke={placed || current ? color : "rgba(255,255,255,0.45)"}
            strokeWidth={current ? 1.6 : 0.8}
            strokeDasharray={placed || current ? undefined : "2 1.5"}
            className={current ? "animate-pulse" : undefined}>
            <title>{`${part.nombre} ${i + 1}: ${placed ? "puesta" : current ? "montando" : "falta"}`}</title>
          </ShapeEl>
        );
      });
    })}
  </svg>
);

/** Lista de partes con su avance, en el mismo color que el dibujo. */
export const PartsList: React.FC<{ product: Product; state: PartState[]; dense?: boolean }> = ({ product, state, dense }) => (
  <ul className={dense ? "space-y-0.5 text-[10px]" : "space-y-1 text-[11px]"}>
    {product.parts.map((part, pi) => {
      const st = state.find((p) => p.id === part.id)!;
      return (
        <li key={part.id} className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: PART_COLORS[pi % PART_COLORS.length] }} />
          <span className={`flex-1 truncate ${st.active ? "font-semibold" : ""}`}>{part.nombre}{st.active ? " · montando" : ""}</span>
          <span className="font-mono">{part.base ? "base" : `${st.done}/${st.total}`}</span>
        </li>
      );
    })}
  </ul>
);
