from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.config import SENSOR_IDS
from app.features import feature_names
from app.models import AnomalyDetector, RULModel

FAST_XGB = {
    "n_estimators": 24,
    "learning_rate": 0.1,
    "max_depth": 2,
    "subsample": 0.9,
    "colsample_bytree": 1.0,
    "min_child_weight": 1,
    "reg_lambda": 1.0,
    "tree_method": "hist",
    "n_jobs": 1,
    "random_state": 7,
    "verbosity": 0,
}


def synthetic_model_frame():
    rng = np.random.default_rng(11)
    rows = []
    for engine in range(1, 9):
        for cycle in range(1, 31):
            # Synthetic degradation feature drives RUL down as cycle rises.
            s2 = float(cycle) + engine * 0.1 + rng.normal(0, 0.05)
            s2_mean5 = s2 * 0.98
            s4 = 100.0 - cycle * 0.6 + rng.normal(0, 0.1)
            s4_mean5 = s4 + 0.1
            s12 = float(cycle) * 0.4 + engine
            s12_diff10 = 4.0 if cycle > 10 else 0.0
            rows.append(
                {
                    "unit": engine,
                    "cycle": cycle,
                    "s2": s2,
                    "s2_mean5": s2_mean5,
                    "s4": s4,
                    "s4_mean5": s4_mean5,
                    "s12": s12,
                    "s12_diff10": s12_diff10,
                    "_target": float(max(0, 150 - cycle * 4)),
                }
            )
    frame = pd.DataFrame(rows)
    feature_columns = ["s2", "s2_mean5", "s4", "s4_mean5", "s12", "s12_diff10"]
    return frame, feature_columns


def test_rul_model_fit_predict_interval_and_calibration():
    frame, cols = synthetic_model_frame()
    model = RULModel(params=FAST_XGB, n_splits=4, alpha=0.2).fit(
        frame[cols], frame["_target"].clip(upper=125), frame["unit"]
    )
    summary = model.calibration_summary()
    assert summary["calibration_rows"] == len(frame)
    assert summary["oof_folds"] == 4
    assert summary["interval_half_width"] >= 0
    assert 0.0 <= summary["oof_coverage"] <= 1.0
    assert summary["oof_rmse"] >= 0

    predictions, lower, upper = model.predict_with_interval(frame[cols])
    assert predictions.shape == (len(frame),)
    assert np.all(predictions >= 0) and np.all(predictions <= 125)
    assert np.all(lower <= predictions) and np.all(predictions <= upper)
    assert np.all(lower >= 0) and np.all(upper <= 125)

    # Reordering DataFrame columns must not change predictions.
    reordered = frame[cols[::-1]]
    np.testing.assert_allclose(model.predict(reordered), predictions, rtol=1e-6, atol=1e-6)

    # Numpy input must work too.
    np.testing.assert_allclose(model.predict(frame[cols].to_numpy()), predictions, rtol=1e-6, atol=1e-6)


def test_rul_model_rejects_bad_inputs():
    frame, cols = synthetic_model_frame()
    with pytest.raises(RuntimeError):
        RULModel(params=FAST_XGB).predict(frame[cols])

    model = RULModel(params=FAST_XGB, n_splits=2).fit(
        frame[cols], frame["_target"].clip(upper=125), frame["unit"]
    )
    with pytest.raises(ValueError, match="Missing model features"):
        model.predict(frame[cols].drop(columns=["s2"]))
    with pytest.raises(ValueError, match="Expected 6 features"):
        model.predict(np.zeros((2, 3)))
    with pytest.raises(ValueError):
        RULModel(params=FAST_XGB).fit(frame[cols].iloc[:10], frame["_target"].iloc[:10], np.ones(10))


def test_failure_probability_vectorized_is_monotonic():
    frame, cols = synthetic_model_frame()
    model = RULModel(params=FAST_XGB, n_splits=2).fit(
        frame[cols], frame["_target"].clip(upper=125), frame["unit"]
    )
    rul_values = np.array([5.0, 25.0, 50.0, 100.0])
    probabilities = model.failure_probability(rul_values, horizon=30)
    assert probabilities.shape == (4,)
    assert np.all(np.diff(probabilities) <= 0)
    assert np.all((probabilities > 0) & (probabilities < 1))


def test_explain_row_is_additive_and_ranked():
    frame, cols = synthetic_model_frame()
    model = RULModel(params=FAST_XGB, n_splits=2).fit(
        frame[cols], frame["_target"].clip(upper=125), frame["unit"]
    )
    explanation = model.explain_row(frame[cols].iloc[[60]], top_n=3)
    assert explanation["additivity_gap"] < 1e-3
    assert explanation["base_value"] + sum(
        item["shap"] for item in model.explain_row(frame[cols].iloc[[60]], top_n=len(cols))["top_contributions"]
    ) == pytest.approx(explanation["raw_prediction"], abs=1e-3)
    assert len(explanation["top_contributions"]) == 3
    magnitudes = [abs(item["shap"]) for item in explanation["top_contributions"]]
    assert magnitudes == sorted(magnitudes, reverse=True)
    assert set(item["sensor"] for item in explanation["sensor_contributions"]).issubset({"s2", "s4", "s12"})
    assert 0.0 <= explanation["lower"] <= explanation["prediction"] <= explanation["upper"] <= 125.0

    with pytest.raises(IndexError):
        model.explain_row(frame[cols], row_index=999)


def test_global_feature_importance_sums_to_100():
    frame, cols = synthetic_model_frame()
    model = RULModel(params=FAST_XGB, n_splits=2).fit(
        frame[cols], frame["_target"].clip(upper=125), frame["unit"]
    )
    importance = model.feature_importance()
    assert len(importance) == len(cols)
    assert sum(item["importance"] for item in importance) == pytest.approx(100.0, abs=1e-3)
    assert [item["importance"] for item in importance] == sorted(
        [item["importance"] for item in importance], reverse=True
    )


def test_anomaly_detector_scores_and_flags():
    rng = np.random.default_rng(5)
    columns = feature_names()
    n_healthy = 500
    healthy = rng.normal(0, 1, size=(n_healthy, len(columns)))
    healthy_frame = pd.DataFrame(healthy, columns=columns)

    detector = AnomalyDetector(flag_threshold=95.0, n_estimators=60, random_state=5)
    detector.fit(healthy_frame, np.ones(n_healthy, dtype=bool))
    summary = detector.summary()
    assert summary["healthy_rows"] == n_healthy
    assert summary["n_features"] == 28

    scores = detector.score(healthy_frame)
    assert scores.shape == (n_healthy,)
    assert np.all((scores >= 0) & (scores <= 100))
    flagged_fraction = detector.flags(healthy_frame).mean()
    assert 0.01 <= flagged_fraction <= 0.12

    # A strongly shifted reading should rank at the top of the healthy baseline.
    outlier = healthy_frame.iloc[[0]].copy()
    outlier.loc[outlier.index[0], SENSOR_IDS] = 9.0
    outlier.loc[outlier.index[0], [f"{s}_mean5" for s in SENSOR_IDS]] = 9.0
    assert detector.score(outlier)[0] == 100.0
    assert detector.flags(outlier)[0] is np.True_ or bool(detector.flags(outlier)[0]) is True


def test_anomaly_detector_rejects_unfitted_and_short_baseline():
    rng = np.random.default_rng(1)
    frame = pd.DataFrame(rng.normal(size=(20, len(feature_names()))), columns=feature_names())
    with pytest.raises(RuntimeError):
        AnomalyDetector().score(frame)
    with pytest.raises(ValueError, match="At least 100 healthy rows"):
        AnomalyDetector(n_estimators=10).fit(frame, np.ones(len(frame), dtype=bool))
