# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
from kronos_ai.demo_clips import pick, to_seconds


def test_to_seconds_une_repetidos_y_traduce():
    ann = [{"label": "spin leg", "segment": [100, 124]}, {"label": "NA", "segment": [0, 49]},
           {"label": "spin leg", "segment": [50, 99]}]
    assert to_seconds(ann, 25, 10) == [
        {"start": 0.0, "end": 2.0, "label": "NA", "es": "Sin acción (fondo)"},
        {"start": 2.0, "end": 5.0, "label": "spin leg", "es": "Enroscar pata (girar)"},
    ]


def test_pick_prefiere_prueba_de_duracion_media_y_variada():
    seg = lambda labels, frames: [{"label": l, "segment": [i * frames, (i + 1) * frames - 1]} for i, l in enumerate(labels)]  # noqa: E731
    db = {
        "Kallax/a": {"subset": "training", "annotation": seg(["x", "y", "z"], 600)},
        "Kallax/b": {"subset": "testing", "annotation": seg(["x", "y"], 900)},
        "Kallax/c": {"subset": "testing", "annotation": seg(["x", "y", "z"], 600)},
        "Kallax/d": {"subset": "testing", "annotation": seg(["x", "y", "z", "w"], 100)},  # muy corto
    }
    assert pick(db, "Kallax", {"Kallax/a", "Kallax/b", "Kallax/c", "Kallax/d"}) == "Kallax/c"
