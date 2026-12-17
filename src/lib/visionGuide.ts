/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Guía del laboratorio: qué pasos están hechos y qué falta para entrenar el modelo propio.
// Funciones puras para que la interfaz y las pruebas usen la misma regla.

export type LabTab = "videos" | "revisar" | "modelo" | "resultados";

export type GuideInput = {
  /** Videos en el laboratorio. */
  videos: number;
  /** Ya se enseñaron los pasos en un video maestro. */
  taught: boolean;
  /** Videos con tramos dudosos sin revisar. */
  doubtful: number;
  /** Videos con todo confirmado (sirven para entrenar). */
  ready: number;
  /** Versión del modelo propio activo, si hay. */
  ownActive: number | null;
};

export const MIN_TRAIN_VIDEOS = 2;

export type ChecklistItem = { id: string; done: boolean; title: string; detail: string; tab: LabTab };

/** Los cuatro requisitos para entrenar, en orden. El primero sin hacer es «lo que sigue». */
export function trainingChecklist(g: GuideInput): ChecklistItem[] {
  return [
    {
      id: "videos", tab: "videos", done: g.videos >= MIN_TRAIN_VIDEOS,
      title: `Sube al menos ${MIN_TRAIN_VIDEOS} videos del mismo proceso`,
      detail: g.videos >= MIN_TRAIN_VIDEOS ? `${g.videos} videos subidos` : `Llevas ${g.videos}: uno sirve para aprender y otro para comprobar`,
    },
    {
      id: "enseñar", tab: "revisar", done: g.taught,
      title: "Enseña los pasos en un video",
      detail: g.taught ? "Pasos enseñados" : "En «Enseñar y revisar»: abre un video, pulsa «Preparar el video», escribe los pasos y marca un ciclo",
    },
    {
      id: "revisar", tab: "revisar", done: g.taught && g.doubtful === 0 && g.ready >= MIN_TRAIN_VIDEOS,
      title: "Confirma lo que Kronos reconoció",
      detail: g.doubtful
        ? `${g.doubtful} video(s) con tramos en ámbar: un clic en cada uno para corregirlo o «Confirmar todo»`
        : g.ready >= MIN_TRAIN_VIDEOS ? `${g.ready} videos confirmados` : "Espera a que Kronos analice tus videos y confírmalos",
    },
    {
      id: "entrenar", tab: "modelo", done: g.ownActive != null,
      title: "Pulsa «Entrenar» y mira la curva",
      detail: g.ownActive != null ? `Tu modelo v${g.ownActive} está activo` : "Tarda segundos. Verás bajar el error época por época y si supera a la referencia",
    },
  ];
}

/** Paso del laboratorio terminado (para marcarlo con ✓ en la barra de pasos). */
export function stepDone(tab: LabTab, g: GuideInput): boolean {
  switch (tab) {
    case "videos": return g.videos > 0;
    case "revisar": return g.taught && g.doubtful === 0 && g.ready > 0;
    case "modelo": return g.ownActive != null;
    default: return false;
  }
}

// ── Bienvenida: se muestra la primera vez; luego se abre con «¿Cómo funciona?» ──
export const WELCOME_KEY = "kronos.bienvenidaVista";

export function welcomeSeen(): boolean {
  try {
    return localStorage.getItem(WELCOME_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWelcomeSeen(seen: boolean): void {
  try {
    if (seen) localStorage.setItem(WELCOME_KEY, "1");
    else localStorage.removeItem(WELCOME_KEY);
  } catch {
    /* sin almacenamiento: se vuelve a mostrar en la próxima visita */
  }
}
