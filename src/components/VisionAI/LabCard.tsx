/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import React from "react";

/** Tarjeta base del Laboratorio de Vision AI: título con icono, acción opcional a la derecha. */
export const LabCard: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode; subtitle?: string }> = ({ title, icon, children, right, subtitle }) => (
  <section className="glass-card p-4 space-y-3">
    <div className="flex items-center gap-2">
      {icon}
      <div>
        <h3 className="font-display font-bold text-sm text-foreground leading-tight">{title}</h3>
        {subtitle && <p className="text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
      {right && <div className="ml-auto">{right}</div>}
    </div>
    {children}
  </section>
);
