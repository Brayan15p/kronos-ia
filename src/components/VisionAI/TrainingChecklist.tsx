/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// «Cómo entrenar»: los cuatro requisitos con su estado real y un botón al primero que falta.
import React from "react";
import { ArrowRight, CheckCircle2, Circle, ListChecks } from "lucide-react";
import { trainingChecklist, type GuideInput, type LabTab } from "@/lib/visionGuide";
import { LabCard as Card } from "./LabCard";

const TrainingChecklist: React.FC<{ guide: GuideInput; onGo: (tab: LabTab) => void }> = ({ guide, onGo }) => {
  const items = trainingChecklist(guide);
  const next = items.findIndex((i) => !i.done);
  return (
    <Card title="Cómo entrenar tu modelo" subtitle="Cuatro pasos. Lo que ya hiciste aparece en verde." icon={<ListChecks className="w-4 h-4 text-primary" />}>
      <ol className="space-y-2">
        {items.map((it, i) => {
          const isNext = i === next;
          return (
            <li key={it.id} className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 ${isNext ? "border-primary/50 bg-primary/[0.06]" : "border-white/[0.06]"}`}>
              {it.done
                ? <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-label="Hecho" />
                : <Circle className={`w-5 h-5 shrink-0 mt-0.5 ${isNext ? "text-primary" : "text-muted-foreground/50"}`} aria-label="Pendiente" />}
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold ${it.done ? "text-muted-foreground line-through decoration-emerald-400/40" : "text-foreground"}`}>{i + 1}. {it.title}</p>
                <p className="text-xs text-muted-foreground">{it.detail}</p>
              </div>
              {isNext && it.tab !== "modelo" && (
                <button onClick={() => onGo(it.tab)} className="btn-primary-glass text-xs flex items-center gap-1 shrink-0">Ir <ArrowRight className="w-3.5 h-3.5" /></button>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
};

export default TrainingChecklist;
