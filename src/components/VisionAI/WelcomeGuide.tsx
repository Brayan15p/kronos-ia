/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Bienvenida: explica en 10 segundos qué hace Kronos y cómo se usa, en palabras de planta.
// Se muestra la primera vez; luego queda recogida y se vuelve a abrir con «¿Cómo funciona?».
import React from "react";
import { ArrowRight, Clock, Film, GraduationCap, Lock, PlayCircle, Timer, Upload, X } from "lucide-react";

const STEPS = [
  { icon: Upload, title: "Graba y sube", text: "Un video con el celular, cámara fija, de 10 a 20 ciclos de la operación." },
  { icon: GraduationCap, title: "Enseña una vez", text: "En un solo ciclo marcas dónde empieza cada paso. Toma unos 2 minutos." },
  { icon: Timer, title: "Kronos mide solo", text: "Reconoce los pasos en todos los ciclos y te da el tiempo de cada uno." },
] as const;

type Props = { onStart: () => void; onExample: () => void; onClose: () => void };

const WelcomeGuide: React.FC<Props> = ({ onStart, onExample, onClose }) => (
  <section aria-labelledby="bienvenida-titulo" className="glass-card p-5 md:p-6 relative overflow-hidden">
    <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
    <button onClick={onClose} aria-label="Cerrar la bienvenida" className="absolute top-3 right-3 text-muted-foreground hover:text-foreground p-1">
      <X className="w-4 h-4" />
    </button>
    <div className="relative max-w-3xl">
      <p className="text-[11px] uppercase tracking-widest text-primary font-semibold">Bienvenido a Kronos</p>
      <h2 id="bienvenida-titulo" className="font-display font-bold text-foreground text-xl md:text-2xl mt-1 leading-tight">
        Mide el tiempo de cada paso de una operación manual, solo con un video.
      </h2>
      <p className="text-sm text-muted-foreground mt-2">
        Sin cronómetro y sin estar al lado del operario. Ideal para estudios de tiempos, balanceo y estandarizar el método.
      </p>
    </div>

    <ol className="relative grid grid-cols-1 md:grid-cols-3 gap-3 mt-5">
      {STEPS.map((s, i) => (
        <li key={s.title} className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">{i + 1}</span>
            <s.icon className="w-4 h-4 text-primary" />
            <span className="font-semibold text-sm text-foreground">{s.title}</span>
          </div>
          <p className="text-xs text-muted-foreground mt-2">{s.text}</p>
        </li>
      ))}
    </ol>

    <div className="relative flex flex-wrap items-center gap-2 mt-5">
      <button onClick={onStart} className="btn-primary-glass text-sm flex items-center gap-1.5"><Upload className="w-4 h-4" /> Subir mi video <ArrowRight className="w-4 h-4" /></button>
      <button onClick={onExample} className="btn-secondary-glass text-sm flex items-center gap-1.5"><PlayCircle className="w-4 h-4" /> Ver un ejemplo primero</button>
    </div>
    <div className="relative flex flex-wrap gap-x-5 gap-y-1 mt-4 text-[11px] text-muted-foreground">
      <span className="flex items-center gap-1"><Lock className="w-3 h-3 text-emerald-400" /> Los videos no salen de este equipo</span>
      <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> Funciona en el navegador, sin instalar nada</span>
      <span className="flex items-center gap-1"><Film className="w-3 h-3" /> MP4, WebM o MOV</span>
    </div>
  </section>
);

export default WelcomeGuide;
