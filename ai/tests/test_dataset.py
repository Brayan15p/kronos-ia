# © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md
import numpy as np
import pandas as pd

from kronos_ai.datasets import ikea_asm


def _man(d):
    ann = ikea_asm.load(d)
    df = ikea_asm.segments_frame(ann)
    meta = {v: {"path": f"/x/{v}.avi", "fps": 25.0, "camera": "dev3"} for v in df.video_id.unique()}
    return ann, df, ikea_asm.build_manifest(df, meta, {"Lack_Side_Table/0002_b"})


def test_background_first_and_classes(synthetic_gt_segments):
    ann = ikea_asm.load(synthetic_gt_segments)
    assert ann.classes[0] == "NA" and set(ann.classes) == {"NA", "pick up leg", "spin leg"}


def test_inclusive_frames_to_ms(synthetic_gt_segments):
    _, _, m = _man(synthetic_gt_segments)
    r = m[(m.video_id == "Lack_Side_Table/0001_a") & (m.original_action_label == "pick up leg")].iloc[0]
    # frames 10..29 inclusivos a 25 fps → 400 ms .. 1200 ms (20 frames = 800 ms)
    assert (r.start_ms, r.end_ms, r.duration_ms) == (400, 1200, 800)


def test_validate_detects_overlap_and_gap():
    df = pd.DataFrame({"video_id": ["v"] * 3, "start_frame": [0, 5, 20], "end_frame": [6, 10, 30]})
    rep = ikea_asm.validate(df)
    assert rep["overlaps"] == 1 and rep["gaps"] == 1


def test_splits_and_no_leakage(synthetic_gt_segments):
    _, _, m = _man(synthetic_gt_segments)
    assert set(m.split) == {"train", "validation", "test"}
    assert ikea_asm.check_leakage(m) == []


def test_leakage_is_detected(synthetic_gt_segments):
    _, _, m = _man(synthetic_gt_segments)
    m.loc[m.index[0], "split"] = "test"  # mismo ensamblaje en dos splits
    assert ikea_asm.check_leakage(m)


def test_val_from_train_groups_by_subject():
    ids = ["F/0001_a", "F/0001_b", "F/0002_a", "F/0003_a"]
    val = ikea_asm.val_from_train(ids, 1, seed=0)
    subj = {v.split("/")[1].split("_")[0] for v in val}
    assert len(subj) == 1 and all(v.split("/")[1].split("_")[0] in subj for v in val)
    assert [v for v in ids if v.split("/")[1].split("_")[0] in subj] == sorted(val)


def test_frame_labels(synthetic_gt_segments):
    _, _, m = _man(synthetic_gt_segments)
    lab = ikea_asm.frame_labels(m, "Lack_Side_Table/0001_a", 50)
    assert lab[9] == 0 and lab[10] == lab[29] != 0 and lab[30] != lab[29]


def test_verb_object_decomposition_from_official_db(tmp_path):
    """Base SQLite SINTÉTICA con el mismo esquema que ikea_annotation_db_full."""
    import sqlite3
    con = sqlite3.connect(tmp_path / "ikea_annotation_db_full")
    con.executescript("""
        create table atomic_actions(id integer primary key, atomic_action text);
        create table annotations(id integer primary key, video_id int, atomic_action_id int,
                                 object_name text, starting_frame int, ending_frame int);
        insert into atomic_actions values (1,'pick up ...'),(2,'spin leg'),(3,'flip ...');
        insert into annotations values (1,1,1,'leg',0,5),(2,1,2,'',6,9),(3,1,3,'table top',10,12);
    """)
    con.commit()
    m = ikea_asm.verb_object_map(tmp_path, ["NA", "flip table top", "pick up leg", "spin leg", "rare"])
    v, o = m["verbs"], m["objects"]
    pairs = [(v[a], o[b]) for a, b in m["class_to_vo"]]
    assert pairs == [("NA", "ninguno"), ("flip", "table top"), ("pick up", "leg"),
                     ("spin leg", "ninguno"), ("rare", "ninguno")]
    assert m["unmatched"] == ["rare"]
