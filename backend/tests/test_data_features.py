from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.data import load_fd001, validate_fd001
from app.features import build_features, feature_metadata, feature_names, latest_rows_by_unit
from app.config import CMAPSS_COLUMNS, SENSOR_IDS


def make_synthetic_sensor_frame(robust: bool = False):
    rows = []
    for unit in (1, 2):
        for cycle in range(1, 13):
            if unit == 1:
                s2 = float(cycle) if not robust else float(2 ** cycle)
            else:
                s2 = float(100 + cycle) if not robust else float(100 - 3 * cycle)
            row = {"unit": unit, "cycle": cycle, "op1": 0.0, "op2": 0.0, "op3": 100.0}
            row.update({sensor: 1.0 for sensor in SENSOR_IDS})
            row["s2"] = s2
            rows.append(row)
    return pd.DataFrame(rows)


def test_fd001_loads_with_expected_shape():
    bundle = load_fd001()
    assert bundle["summary"] == {
        "train_rows": 20631,
        "test_rows": 13096,
        "train_engines": 100,
        "test_engines": 100,
    }
    train = bundle["train"]
    assert len(CMAPSS_COLUMNS) == 26
    assert train["target"].min() == pytest.approx(0.0)
    assert train["target"].max() == pytest.approx(125.0)
    assert train.groupby("unit")["cycle"].min().eq(1).all()


def test_validate_rejects_incomplete_truth():
    bundle = load_fd001()
    truth = bundle["truth"].iloc[:-1].copy()
    with pytest.raises(ValueError):
        validate_fd001(bundle["train"], bundle["test"], truth)


def test_missing_dataset_file_raises_clear_error(tmp_path):
    from app.data import load_train_frame

    with pytest.raises(FileNotFoundError, match="Missing dataset file"):
        load_train_frame(tmp_path)


def test_feature_shape_names_and_no_nan():
    frame = pd.concat([make_synthetic_sensor_frame().assign(unit=u + 10) for u in range(5)], ignore_index=True)
    features = build_features(frame)
    assert features.shape == (len(frame), 70)
    assert list(features.columns) == feature_names()
    assert not features.isna().any().any()
    assert features["s2_mean5"].dtype == np.float32


def test_rolling_features_are_computed_per_engine():
    frame = make_synthetic_sensor_frame()
    features = build_features(frame)
    engine1 = features.iloc[:12].reset_index(drop=True)
    engine2 = features.iloc[12:].reset_index(drop=True)

    # Engine 2 starts at 101, so no value from engine 1 may leak into its first window.
    assert engine2.loc[0, "s2"] == pytest.approx(101.0)
    assert engine2.loc[0, "s2_mean5"] == pytest.approx(101.0)
    assert engine2.loc[0, "s2_mean15"] == pytest.approx(101.0)
    assert engine2.loc[0, "s2_diff10"] == pytest.approx(0.0)

    # Engine 1: cycle 6 has 5-cycle mean (2+3+4+5+6)/5 = 4.
    assert engine1.loc[5, "s2_mean5"] == pytest.approx(4.0)
    # 10-cycle change is defined from cycle 11 onward.
    assert engine1.loc[10, "s2_diff10"] == pytest.approx(10.0)
    assert engine2.loc[10, "s2_diff10"] == pytest.approx(10.0)
    assert engine1.loc[9, "s2_diff10"] == pytest.approx(0.0)


def test_features_are_independent_of_input_row_order():
    frame = make_synthetic_sensor_frame()
    shuffled = frame.sample(frac=1.0, random_state=7).reset_index(drop=True)
    original = build_features(frame)
    rebuilt = build_features(shuffled)
    pd.testing.assert_frame_equal(original, rebuilt)


def test_build_features_requires_sensor_columns():
    frame = make_synthetic_sensor_frame().drop(columns=["s12"])
    with pytest.raises(ValueError, match="Missing required columns"):
        build_features(frame)


def test_feature_metadata_labels():
    meta = feature_metadata("s12_diff10")
    assert meta["sensor"] == "s12"
    assert meta["tag"] == "phi"
    assert meta["label"] == "Fuel flow ratio · 10-cycle change"
    assert feature_metadata("s4")["label"] == "LPT outlet temp (s4)"


def test_latest_rows_by_unit():
    frame = make_synthetic_sensor_frame()
    features = build_features(frame)
    units = frame.sort_values(["unit", "cycle"])["unit"].to_numpy()
    latest = latest_rows_by_unit(features, units)
    assert len(latest) == 2
    assert latest["s2"].tolist() == pytest.approx([12.0, 112.0])
