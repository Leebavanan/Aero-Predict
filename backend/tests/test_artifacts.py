from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest

from app.config import ARTIFACTS_DIR, RUL_CAP, SENSOR_IDS
from app.features import build_features

pytestmark = pytest.mark.skipif(
    not (ARTIFACTS_DIR / "pipeline_manifest.json").is_file(),
    reason="Run `python scripts/train.py` to generate artifacts first",
)


def load_json(name: str):
    return json.loads((ARTIFACTS_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def artifacts():
    manifest = load_json("pipeline_manifest.json")
    fleet = load_json("fleet.json")
    insights = load_json("model_insights.json")
    raw_windows = load_json("raw_windows.json")
    bundle = joblib.load(ARTIFACTS_DIR / "model_bundle.joblib")
    return manifest, fleet, insights, raw_windows, bundle


def test_manifest_inventory_and_files_exist(artifacts):
    manifest, fleet, insights, raw_windows, bundle = artifacts
    assert manifest["engine_count"] == 100
    assert manifest["engine_files"] == 100
    assert manifest["candidate_models"] == ["Ridge", "ExtraTrees", "HistGradientBoosting", "XGBoost"]
    assert manifest["model_version"] == bundle["metadata"]["model_version"]
    assert (ARTIFACTS_DIR / "model_bundle.joblib").is_file()
    assert (ARTIFACTS_DIR / "fleet.json").is_file()
    assert (ARTIFACTS_DIR / "model_insights.json").is_file()
    assert (ARTIFACTS_DIR / "raw_windows.json").is_file()
    assert (ARTIFACTS_DIR / "twin_profiles.json").is_file()
    assert manifest["artifacts"]["twin_profiles"] == "twin_profiles.json"
    assert len(list((ARTIFACTS_DIR / "engines").glob("AP-*.json"))) == 100
    assert all(size > 0 for size in manifest["file_bytes"].values())
    assert len(raw_windows) == 100
    assert all(len(rows) == 20 for rows in raw_windows.values())


def test_fleet_counts_and_buckets_add_up(artifacts):
    _, fleet, _, _, _ = artifacts
    assert len(fleet["engines"]) == 100
    assert fleet["summary"]["total_engines"] == 100
    assert sum(row["count"] for row in fleet["status_distribution"]) == 100
    assert sum(row["count"] for row in fleet["rul_buckets"]) == 100
    for status, count in fleet["status_counts"].items():
        assert sum(1 for engine in fleet["engines"] if engine["status"] == status) == count
    assert fleet["status_counts"]["critical"] == fleet["summary"]["critical_count"]
    assert fleet["summary"]["engines_need_attention"] == (
        fleet["status_counts"]["critical"] + fleet["status_counts"]["warning"]
    )
    assert fleet["summary"]["alert_count"] == len(fleet["alerts"])
    assert fleet["summary"]["actionable_alert_count"] == (
        fleet["status_counts"]["critical"] + fleet["status_counts"]["warning"]
    )


def test_engines_are_sorted_and_prioritised(artifacts):
    _, fleet, _, _, _ = artifacts
    ids = [engine["engine_id"] for engine in fleet["engines"]]
    assert ids == [f"AP-{unit:03d}" for unit in range(1, 101)]
    priorities = [engine["priority_index"] for engine in fleet["engines"]]
    assert min(priorities) >= 0 and max(priorities) <= 100
    queue_priorities = [engine["priority_index"] for engine in fleet["priority_queue"]]
    assert queue_priorities == sorted(queue_priorities, reverse=True)
    assert len(fleet["priority_queue"]) == 8
    for engine in fleet["engines"]:
        assert 0 <= engine["predicted_rul"] <= RUL_CAP
        assert engine["rul_lower"] <= engine["predicted_rul"] <= engine["rul_upper"]
        assert 0 <= engine["health_index"] <= 100
        assert 0 <= engine["failure_probability_30"] <= 1


def test_engine_details_match_summary_and_do_not_leak_ground_truth(artifacts):
    _, fleet, _, _, _ = artifacts
    by_id = {engine["engine_id"]: engine for engine in fleet["engines"]}
    for identifier in ("AP-001", "AP-034", "AP-100"):
        text = (ARTIFACTS_DIR / "engines" / f"{identifier}.json").read_text(encoding="utf-8")
        assert "actual_rul" not in text
        detail = json.loads(text)
        assert detail["engine"] == by_id[identifier]
        trajectories = detail["trajectories"]
        cycles = trajectories["cycles"]
        assert len(cycles) == by_id[identifier]["observed_cycles"]
        for key in ("rul_predicted", "rul_lower", "rul_upper", "anomaly_score"):
            assert len(trajectories[key]) == len(cycles)
        assert set(trajectories["sensor_history"]) == set(SENSOR_IDS)
        assert len(detail["sensor_snapshot"]) == 14
        assert len(detail["explanation"]["top_contributions"]) <= 8
        assert detail["explanation"]["additivity_gap"] < 0.01
        assert detail["recommendation"]["code"] == by_id[identifier]["recommendation_code"]


def test_model_insights_are_consistent(artifacts):
    _, fleet, insights, _, _ = artifacts
    assert len(insights["evaluation"]) == 100
    assert len(insights["candidates"]) == 4
    assert sum(1 for candidate in insights["candidates"] if candidate["selected"]) == 1
    assert next(c["model"] for c in insights["candidates"] if c["selected"]) == "XGBoost"
    metrics = insights["metrics"]
    assert 0 < metrics["interval_coverage_capped"] <= 100
    assert 0 < metrics["average_interval_width"] < RUL_CAP
    assert metrics["test_uncapped"]["rmse"] > 0
    assert len(insights["feature_importance"]) == 16
    assert insights["feature_importance"][0]["importance"] >= insights["feature_importance"][1]["importance"]
    assert insights["feature_importance"][0]["sensor"] in SENSOR_IDS
    assert insights["anomaly_detection"]["healthy_rows"] > 1000
    assert len(insights["limitations"]) >= 5
    assert insights["disclaimer"] == fleet["disclaimer"]
    covered = sum(1 for row in insights["evaluation"] if row["covered_capped"])
    assert round(covered / 100 * 100, 1) == metrics["interval_coverage_capped"]


def test_twin_profile_covers_rul_axis_and_all_sensors():
    profile = load_json("twin_profiles.json")
    assert profile["profile_version"] == "1.0.0"
    assert profile["rul_axis"] == list(range(0, RUL_CAP + 1))
    assert set(profile["deviation_pct"]) == set(SENSOR_IDS)
    assert set(profile["noise_std_pct"]) == set(SENSOR_IDS)
    for sensor in SENSOR_IDS:
        curve = profile["deviation_pct"][sensor]
        assert len(curve) == RUL_CAP + 1
        assert all(value is not None and np.isfinite(value) for value in curve)
        assert profile["noise_std_pct"][sensor] >= 0
    # FD001 degradation direction: LPT outlet temperature rises as RUL approaches zero.
    assert profile["deviation_pct"]["s4"][0] > profile["deviation_pct"]["s4"][RUL_CAP]
    assert profile["deviation_pct"]["s11"][0] > profile["deviation_pct"]["s11"][RUL_CAP]
    assert [fault["id"] for fault in profile["faults"]] == ["hpc_distress"]


def test_saved_model_recomputes_engine_prediction_from_raw_window(artifacts):
    _, fleet, _, raw_windows, bundle = artifacts
    engine = next(row for row in fleet["engines"] if row["engine_id"] == "AP-034")
    frame = pd.DataFrame(raw_windows["AP-034"])
    features = build_features(frame)
    rul_model = bundle["rul_model"]
    rul, lower, upper = rul_model.predict_with_interval(features.tail(1))
    assert float(rul[0]) == pytest.approx(engine["predicted_rul"], abs=0.02)
    assert float(lower[0]) == pytest.approx(engine["rul_lower"], abs=0.02)
    assert float(upper[0]) == pytest.approx(engine["rul_upper"], abs=0.02)

    anomaly_score = float(bundle["anomaly_detector"].score(features.tail(1))[0])
    assert anomaly_score == pytest.approx(engine["anomaly_score"], abs=0.05)

    explanation = rul_model.explain_row(features.tail(1), top_n=5)
    assert np.isfinite(explanation["raw_prediction"])
    assert explanation["additivity_gap"] < 0.01
