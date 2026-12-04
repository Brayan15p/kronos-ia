# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
"""Traducción PROPUESTA (sin validar por el semillero) de las 33 etiquetas de IKEA ASM.

Se separan tres niveles y no se asume correspondencia entre ellos:
1) etiqueta original IKEA ASM (fuente de verdad), 2) traducción al español (este archivo),
3) therbligs / operaciones industriales genéricas: NO se mapean automáticamente (pendiente de validar).
"""
LABELS_ES = {
    "NA": "Sin acción (fondo)", "other": "Otra acción",
    "align leg screw with table thread": "Alinear tornillo de la pata con la rosca",
    "align side panel holes with front panel dowels": "Alinear agujeros del panel lateral con espigas",
    "attach drawer back panel": "Fijar panel trasero del cajón",
    "attach drawer side panel": "Fijar panel lateral del cajón",
    "attach shelf to table": "Fijar repisa a la mesa",
    "flip shelf": "Voltear repisa", "flip table": "Voltear mesa", "flip table top": "Voltear tablero",
    "insert drawer pin": "Insertar pasador del cajón",
    "lay down back panel": "Bajar panel trasero", "lay down bottom panel": "Bajar panel inferior",
    "lay down front panel": "Bajar panel frontal", "lay down leg": "Bajar pata",
    "lay down shelf": "Bajar repisa", "lay down side panel": "Bajar panel lateral",
    "lay down table top": "Bajar tablero",
    "pick up back panel": "Tomar panel trasero", "pick up bottom panel": "Tomar panel inferior",
    "pick up front panel": "Tomar panel frontal", "pick up leg": "Tomar pata",
    "pick up pin": "Tomar pasador", "pick up shelf": "Tomar repisa",
    "pick up side panel": "Tomar panel lateral", "pick up table top": "Tomar tablero",
    "position the drawer right side up": "Poner el cajón al derecho",
    "push table": "Empujar mesa", "push table top": "Empujar tablero",
    "rotate table": "Girar mesa", "slide bottom of drawer": "Deslizar fondo del cajón",
    "spin leg": "Enroscar pata (girar)", "tighten leg": "Apretar pata",
}


def to_es(label: str) -> str | None:
    return LABELS_ES.get(label)
