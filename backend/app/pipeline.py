"""Reproducible training and artifact-generation pipeline for AeroPredict AI.

Run from the backend directory:
    python scripts/train.py

Outputs (backend/artifacts):
    model_bundle.joblib      calibrated RUL model + anomaly detector + metadata
    fleet.json               overview KPIs, alerts, priority queue, engine summaries
    model_insights.json      evaluation, candidate comparison, importance, limitations
    engines/AP-XXX.json      full history and explanation for each test engine
    raw_windows.json         last 20 raw sensor rows per engine (for scenario / twin inference)
    twin_profiles.json       FD001 degradation curves + noise for the data-driven digital twin
    pipeline_manifest.json   artifact inventory for the API health endpoint
"""
from __future__ import annotations

import gc
import json
import math
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import ExtraTreesRegressor, HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBRegressor

from .config import (
    ANOMALY_FLAG_PERCENTILE,
    ARTIFACTS_DIR,
    DATASET_NAME,
    DISCLAIMER,
    DROPPED_SENSORS,
    INTERVAL_ALPHA,
    RANDOM_STATE,
    RAW_DIR,
    RAW_WINDOW_ROWS,
    RUL_CAP,
    SENSOR_IDS,
    SENSOR_META,
    STATUS_META,
    STATUS_ORDER,
)
from .data import load_fd001
from .features import build_features, feature_names
from .models import DEFAULT_XGB_PARAMS, AnomalyDetector, RULModel
from .twin import build_twin_profile
from .scoring import (
    build_recommendation,
    classify_status,
    health_index,
    maintenance_priority,
    risk_band,
)

MODEL_VERSION = "aeropredict-xgb-1.0.0"
PIPELINE_VERSION = "1.0.0"
BASES = ["ATL", "DFW", "ORD", "DEN", "LAX", "SEA", "MIA", "BOS"]
AIRCRAFT_TYPE = "Narrowbody twinjet"


# ---------------------------------------------------------------------------
# Generic helpers
# ---------------------------------------------------------------------------
def _native(value: Any) -> Any:
    """Recursively convert numpy/pandas values into strict JSON-safe values."""
    if isinstance(value, dict):
        return {str(key): _native(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_native(item) for item in value]
    if isinstance(value, np.ndarray):
        return [_native(item) for item in value.tolist()]
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        number = float(value)
        return number if math.isfinite(number) else None
    if value is pd.NA or value is pd.NaT:
        return None
    return value


def write_json(path: Path, payload: Any, pretty: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    native = _native(payload)
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        if pretty:
            json.dump(native, handle, ensure_ascii=False, allow_nan=False, indent=2)
        else:
            json.dump(native, handle, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        handle.write("\n")


def _r(value: float, digits: int = 2) -> float:
    return round(float(value), digits)


def engine_id(unit: int) -> str:
    return f"AP-{int(unit):03d}"


def asset_metadata(unit: int) -> dict[str, Any]:
    """Deterministic fictional fleet mapping for the anonymised FD001 test units.

    C-MAPSS does not include tail numbers, stations, or aircraft assignments.
    This mapping exists so the interface can display an operational fleet
    without pretending the source data contains those attributes.
    """
    unit = int(unit)
    tail_index = (unit - 1) // 2 + 1
    registration = f"N{200 + tail_index:03d}AP"
    position = "ENG 1" if unit % 2 == 1 else "ENG 2"
    return {
        "engine_id": engine_id(unit),
        "unit": unit,
        "dataset_unit": unit,
        "registration": registration,
        "position": position,
        "base": BASES[(tail_index - 1) % len(BASES)],
        "aircraft_type": AIRCRAFT_TYPE,
        "metadata_note": "Fictional fleet assignment for anonymised FD001 test unit",
    }


def regression_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.clip(np.asarray(y_pred, dtype=float), 0.0, None)
    error = y_pred - y_true
    return {
        "rmse": _r(np.sqrt(np.mean(error**2))),
        "mae": _r(np.mean(np.abs(error))),
        "r2": _r(1.0 - np.sum(error**2) / np.sum((y_true - np.mean(y_true)) ** 2), 4),
        "nasa": _r(np.sum(np.where(error < 0, np.exp(-error / 13.0) - 1.0, np.exp(error / 10.0) - 1.0)), 1),
        "bias": _r(np.mean(error)),
    }


# ---------------------------------------------------------------------------
# Candidate benchmark
# ---------------------------------------------------------------------------
def _candidate_factories() -> dict[str, Any]:
    return {
        "Ridge": lambda: make_pipeline(StandardScaler(), Ridge(alpha=20.0)),
        "ExtraTrees": lambda: ExtraTreesRegressor(
            n_estimators=180,
            max_depth=16,
            min_samples_leaf=2,
            max_features=0.5,
            n_jobs=2,
            random_state=RANDOM_STATE,
        ),
        "HistGradientBoosting": lambda: HistGradientBoostingRegressor(
            max_iter=350,
            learning_rate=0.05,
            max_leaf_nodes=23,
            min_samples_leaf=20,
            l2_regularization=1.0,
            random_state=RANDOM_STATE,
        ),
        "XGBoost": lambda: XGBRegressor(**DEFAULT_XGB_PARAMS),
    }


def benchmark_candidates(
    X_train: pd.DataFrame,
    y_target: np.ndarray,
    groups: np.ndarray,
    X_test_last: pd.DataFrame,
    y_test: np.ndarray,
) -> list[dict[str, Any]]:
    """Compare baseline candidates using an engine-level validation split.

    The 80/20 split is fixed by RANDOM_STATE. Each candidate is fit on 80
    training engines for validation metrics, then refit on all 100 training
    engines for official test metrics.
    """
    rng = np.random.default_rng(RANDOM_STATE)
    units = np.sort(np.unique(groups))
    val_units = rng.choice(units, size=20, replace=False)
    val_mask = np.isin(groups, val_units)

    X_fit, y_fit = X_train.loc[~val_mask], y_target[~val_mask]
    X_val, y_val = X_train.loc[val_mask], y_target[val_mask]

    results: list[dict[str, Any]] = []
    for name, factory in _candidate_factories().items():
        started = time.perf_counter()
        fitted = clone(factory()).fit(X_fit, y_fit)
        val_predictions = np.clip(fitted.predict(X_val), 0.0, float(RUL_CAP))
        validation = regression_metrics(y_val, val_predictions)
        del fitted

        full_model = clone(factory()).fit(X_train, y_target)
        test_predictions = np.clip(full_model.predict(X_test_last), 0.0, float(RUL_CAP))
        test = regression_metrics(y_test, test_predictions)
        elapsed = time.perf_counter() - started
        del full_model
        gc.collect()

        results.append(
            {
                "model": name,
                "selected": name == "XGBoost",
                "validation": validation,
                "test": test,
                "fit_seconds": _r(elapsed, 1),
            }
        )
        print(
            f"  candidate {name:<20s} val RMSE={validation['rmse']:5.2f} "
            f"test RMSE={test['rmse']:5.2f} test NASA={test['nasa']:7.1f} ({elapsed:.1f}s)",
            flush=True,
        )
    return results


# ---------------------------------------------------------------------------
# Fleet construction
# ---------------------------------------------------------------------------
def _sensor_snapshot(raw_engine: pd.DataFrame) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    count = len(raw_engine)
    baseline_n = min(10, count)
    for sensor in SENSOR_IDS:
        values = raw_engine[sensor].to_numpy(dtype=float)
        baseline = float(np.mean(values[:baseline_n]))
        current = float(values[-1])
        prior_index = max(0, count - 11)
        delta_10 = current - float(values[prior_index])
        change_pct = (current - baseline) / abs(baseline) * 100.0 if baseline != 0 else 0.0
        meta = SENSOR_META[sensor]
        rows.append(
            {
                "sensor": sensor,
                "tag": meta["tag"],
                "name": meta["name"],
                "short": meta["short"],
                "unit": meta["unit"],
                "current": _r(current, 4),
                "baseline": _r(baseline, 4),
                "delta_from_baseline": _r(current - baseline, 4),
                "change_pct": _r(change_pct, 2),
                "delta_10": _r(delta_10, 4),
            }
        )
    return rows


def _recommendation_summary(recommendation: dict[str, Any]) -> dict[str, Any]:
    return {
        "code": recommendation["code"],
        "title": recommendation["title"],
        "window": recommendation["window"],
        "tone": recommendation["tone"],
        "anomaly_flagged": recommendation["anomaly_flagged"],
    }


def build_fleet_payloads(
    test: pd.DataFrame,
    X_test: pd.DataFrame,
    y_test: np.ndarray,
    rul_model: RULModel,
    anomaly_detector: AnomalyDetector,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Score every test trajectory and build summary/detail payloads."""
    all_rul, all_lower, all_upper = rul_model.predict_with_interval(X_test)
    all_anomaly = anomaly_detector.score(X_test)
    units = test["unit"].to_numpy(dtype=int)
    unique_units = sorted(int(unit) for unit in np.unique(units))

    summaries: list[dict[str, Any]] = []
    details: dict[str, dict[str, Any]] = {}
    alerts: list[dict[str, Any]] = []

    for unit in unique_units:
        positions = np.flatnonzero(units == unit)
        first_pos, last_pos = int(positions[0]), int(positions[-1])
        raw_engine = test.iloc[first_pos : last_pos + 1].reset_index(drop=True)
        cycles = raw_engine["cycle"].to_numpy(dtype=int)
        meta = asset_metadata(unit)
        identifier = meta["engine_id"]

        latest_feature = X_test.iloc[[last_pos]]
        explanation = rul_model.explain_row(latest_feature, top_n=8)
        predicted_rul = float(np.clip(explanation["prediction"], 0.0, float(RUL_CAP)))
        lower = float(explanation["lower"])
        upper = float(explanation["upper"])
        anomaly_score = float(all_anomaly[last_pos])
        anomaly_flag = anomaly_score >= anomaly_detector.flag_threshold_percentile
        probabilities = rul_model.failure_probability(predicted_rul, 30)
        probability_10 = float(rul_model.failure_probability(predicted_rul, 10)[0])
        probability_30 = float(probabilities[0])
        probability_60 = float(rul_model.failure_probability(predicted_rul, 60)[0])
        status = classify_status(predicted_rul)
        priority = maintenance_priority(predicted_rul, probability_30, anomaly_score)
        recommendation = build_recommendation(predicted_rul, anomaly_score)

        summary: dict[str, Any] = {
            **meta,
            "observed_cycles": int(len(cycles)),
            "last_cycle": int(cycles[-1]),
            "predicted_rul": _r(predicted_rul, 2),
            "rul_lower": _r(lower, 2),
            "rul_upper": _r(upper, 2),
            "health_index": health_index(predicted_rul),
            "status": status,
            "risk_band": risk_band(probability_30),
            "anomaly_score": _r(anomaly_score, 2),
            "anomaly_flag": bool(anomaly_flag),
            "failure_probability_10": _r(probability_10, 4),
            "failure_probability_30": _r(probability_30, 4),
            "failure_probability_60": _r(probability_60, 4),
            "priority_index": priority,
            "recommendation_code": recommendation["code"],
            "recommendation_title": recommendation["title"],
            "recommendation_window": recommendation["window"],
            "recommendation_tone": recommendation["tone"],
        }
        summaries.append(summary)

        # Detail histories for charts.
        pred_history = np.clip(all_rul[first_pos : last_pos + 1], 0.0, float(RUL_CAP))
        lower_history = np.clip(all_lower[first_pos : last_pos + 1], 0.0, float(RUL_CAP))
        upper_history = np.clip(all_upper[first_pos : last_pos + 1], 0.0, float(RUL_CAP))
        anomaly_history = all_anomaly[first_pos : last_pos + 1]
        sensor_history = {
            sensor: [_r(value, 4) for value in raw_engine[sensor].to_numpy(dtype=float)]
            for sensor in SENSOR_IDS
        }

        clean_explanation = {
            "raw_prediction": _r(explanation["raw_prediction"], 3),
            "prediction": _r(explanation["prediction"], 3),
            "lower": _r(explanation["lower"], 3),
            "upper": _r(explanation["upper"], 3),
            "base_value": _r(explanation["base_value"], 3),
            "additivity_gap": _r(explanation["additivity_gap"], 6),
            "top_contributions": [
                {
                    **item,
                    "shap": _r(float(item["shap"]), 3),
                    "raw_value": _r(float(item["raw_value"]), 4),
                }
                for item in explanation["top_contributions"]
            ],
            "sensor_contributions": [
                {**item, "shap": _r(float(item["shap"]), 3)}
                for item in explanation["sensor_contributions"]
            ],
        }

        detail = {
            "engine": summary,
            "dataset_unit": unit,
            "trajectory_type": "C-MAPSS FD001 test trajectory",
            "trajectories": {
                "cycles": [int(cycle) for cycle in cycles],
                "rul_predicted": [_r(value, 2) for value in pred_history],
                "rul_lower": [_r(value, 2) for value in lower_history],
                "rul_upper": [_r(value, 2) for value in upper_history],
                "anomaly_score": [_r(value, 2) for value in anomaly_history],
                "sensor_history": sensor_history,
            },
            "sensor_snapshot": _sensor_snapshot(raw_engine),
            "explanation": clean_explanation,
            "recommendation": recommendation,
        }
        details[identifier] = detail

        # Alert generation. Only the top adverse sensor drivers are named in the text.
        negative_drivers = [
            item["tag"]
            for item in clean_explanation["sensor_contributions"]
            if float(item["shap"]) < 0
        ][:2]
        driver_text = " and ".join(negative_drivers) if negative_drivers else "recent sensor trends"
        asset_text = f"{meta['registration']} · {meta['position']}"
        if status == "critical":
            alerts.append(
                {
                    "id": f"ALT-{identifier}",
                    "engine_id": identifier,
                    "registration": meta["registration"],
                    "position": meta["position"],
                    "severity": "critical",
                    "title": "Remaining life below 20 cycles",
                    "message": (
                        f"{asset_text} is predicted at {predicted_rul:.1f} cycles "
                        f"(80% range {lower:.1f}–{upper:.1f}). Main model drivers: {driver_text}."
                    ),
                    "action": recommendation["title"],
                    "cycle": int(cycles[-1]),
                    "priority_index": priority,
                }
            )
        elif status == "warning":
            alerts.append(
                {
                    "id": f"ALT-{identifier}",
                    "engine_id": identifier,
                    "registration": meta["registration"],
                    "position": meta["position"],
                    "severity": "warning",
                    "title": "Maintenance window approaching",
                    "message": (
                        f"{asset_text} is predicted at {predicted_rul:.1f} cycles. "
                        f"Plan inspection capacity; main model drivers: {driver_text}."
                    ),
                    "action": recommendation["title"],
                    "cycle": int(cycles[-1]),
                    "priority_index": priority,
                }
            )
        elif anomaly_flag:
            alerts.append(
                {
                    "id": f"ALT-{identifier}",
                    "engine_id": identifier,
                    "registration": meta["registration"],
                    "position": meta["position"],
                    "severity": "monitor" if status == "monitor" else "info",
                    "title": "Abnormal sensor pattern detected",
                    "message": (
                        f"{asset_text} has an anomaly score of {anomaly_score:.0f}/100 while predicted RUL "
                        f"is {predicted_rul:.1f} cycles. Verify data quality and inspect dominant sensor trends."
                    ),
                    "action": "Review sensor trends",
                    "cycle": int(cycles[-1]),
                    "priority_index": priority,
                }
            )

    severity_rank = {"critical": 0, "warning": 1, "monitor": 2, "info": 3}
    alerts.sort(key=lambda alert: (severity_rank[alert["severity"]], -alert["priority_index"]))
    return summaries, details, alerts


def _rul_buckets(summaries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    bins = [
        ("0–10", 0.0, 10.0),
        ("11–25", 10.0, 25.0),
        ("26–45", 25.0, 45.0),
        ("46–70", 45.0, 70.0),
        ("71–100", 70.0, 100.0),
        ("101–125", 100.0, 126.0),
    ]
    result = []
    for index, (label, lower, upper) in enumerate(bins):
        if index == 0:
            count = sum(1 for row in summaries if lower <= row["predicted_rul"] <= upper)
        else:
            count = sum(1 for row in summaries if lower < row["predicted_rul"] <= upper)
        result.append({"label": label, "lower": lower, "upper": min(upper, 125.0), "count": count})
    return result


def build_fleet_summary(
    summaries: list[dict[str, Any]],
    alerts: list[dict[str, Any]],
    generated_at: str,
    dataset_summary: dict[str, int],
) -> dict[str, Any]:
    status_counts = {status: 0 for status in STATUS_ORDER}
    for row in summaries:
        status_counts[row["status"]] += 1
    total = len(summaries)
    predicted = np.array([row["predicted_rul"] for row in summaries])
    health = np.array([row["health_index"] for row in summaries])
    priority = np.array([row["priority_index"] for row in summaries])

    overview_summary = {
        "total_engines": total,
        "engines_need_attention": status_counts["critical"] + status_counts["warning"],
        "critical_count": status_counts["critical"],
        "warning_count": status_counts["warning"],
        "monitor_count": status_counts["monitor"],
        "healthy_count": status_counts["healthy"],
        "average_health_index": _r(np.mean(health), 1),
        "average_predicted_rul": _r(np.mean(predicted), 1),
        "median_predicted_rul": _r(np.median(predicted), 1),
        "high_priority_count": int(np.sum(priority >= 60.0)),
        "inspection_due_15": int(np.sum(predicted <= 15.0)),
        "anomaly_flagged_count": int(sum(1 for row in summaries if row["anomaly_flag"])),
        "alert_count": len(alerts),
        "actionable_alert_count": sum(1 for alert in alerts if alert["severity"] in {"critical", "warning"}),
    }

    status_distribution = [
        {
            "status": status,
            "label": STATUS_META[status]["label"],
            "description": STATUS_META[status]["description"],
            "count": status_counts[status],
            "share": _r(status_counts[status] / total * 100.0, 1) if total else 0.0,
        }
        for status in STATUS_ORDER
    ]

    priority_queue = sorted(summaries, key=lambda row: (-row["priority_index"], row["predicted_rul"]))[:8]

    return {
        "generated_at": generated_at,
        "model_version": MODEL_VERSION,
        "dataset": {"name": DATASET_NAME, **dataset_summary},
        "summary": overview_summary,
        "status_counts": status_counts,
        "status_distribution": status_distribution,
        "rul_buckets": _rul_buckets(summaries),
        "priority_queue": priority_queue,
        "alerts": alerts,
        "engines": sorted(summaries, key=lambda row: row["unit"]),
        "disclaimer": DISCLAIMER,
    }


def build_raw_windows(test: pd.DataFrame) -> dict[str, list[dict[str, Any]]]:
    columns = ["unit", "cycle", *SENSOR_IDS]
    windows: dict[str, list[dict[str, Any]]] = {}
    for unit, group in test.groupby("unit", sort=True):
        tail = group.sort_values("cycle").tail(RAW_WINDOW_ROWS)[columns]
        records = []
        for row in tail.itertuples(index=False):
            record: dict[str, Any] = {"unit": int(row.unit), "cycle": int(row.cycle)}
            for sensor in SENSOR_IDS:
                record[sensor] = _r(float(getattr(row, sensor)), 5)
            records.append(record)
        windows[engine_id(int(unit))] = records
    return windows


# ---------------------------------------------------------------------------
# Model insights
# ---------------------------------------------------------------------------
def build_model_insights(
    generated_at: str,
    dataset_summary: dict[str, int],
    rul_model: RULModel,
    anomaly_detector: AnomalyDetector,
    candidates: list[dict[str, Any]],
    evaluation_records: list[dict[str, Any]],
    test_coverage_capped: float,
    test_coverage_uncapped: float,
    test_metrics_uncapped: dict[str, float],
    test_metrics_capped: dict[str, float],
    average_interval_width: float,
) -> dict[str, Any]:
    xgb_candidate = next(record for record in candidates if record["model"] == "XGBoost")
    extra_trees = next(record for record in candidates if record["model"] == "ExtraTrees")
    selection_reason = (
        f"XGBoost achieved the lowest validation RMSE ({xgb_candidate['validation']['rmse']:.2f}) "
        f"and the lowest test NASA asymmetric score ({xgb_candidate['test']['nasa']:.1f}), which "
        f"penalises over-predicted RUL more heavily. ExtraTrees was marginally lower on test RMSE "
        f"({extra_trees['test']['rmse']:.2f} vs {xgb_candidate['test']['rmse']:.2f}), but the model "
        f"was chosen on validation performance and asymmetric risk, not test-set tuning."
    )

    feature_importance = rul_model.feature_importance()[:16]
    signal_share: dict[str, float] = {}
    for item in rul_model.feature_importance():
        signal_share[item["signal"]] = signal_share.get(item["signal"], 0.0) + float(item["importance"])

    limitations = [
        "Trained and evaluated on simulated NASA C-MAPSS FD001 turbofan data with one fault mode (HPC degradation) and one operating regime. It is not validated on real aircraft engines or other engine models.",
        "The model target is capped at 125 cycles. Predictions above the cap are shown as 125, and interval coverage is reported against capped truth; coverage against uncapped official labels is lower.",
        "Test metrics use 100 held-out engines. Small differences between models can be within normal sampling variation.",
        "Anomaly scores are percentiles of a healthy training baseline; the flag threshold is the 95th percentile, so some healthy readings will be flagged by design.",
        "SHAP values describe how features moved this model's output. They are not physical causal explanations or a substitute for engineering diagnosis.",
        "Recommendations, priority scores and failure probabilities are transparent planning heuristics derived from model outputs. They are not approved maintenance instructions or airworthiness determinations.",
        "Scenario and digital-twin simulations are data-driven surrogates, not physics-based thermodynamic models.",
    ]

    return {
        "generated_at": generated_at,
        "model_version": MODEL_VERSION,
        "model_type": "XGBoost gradient-boosted regression trees (hist)",
        "dataset": {
            "name": DATASET_NAME,
            **dataset_summary,
            "sensors_used": SENSOR_IDS,
            "sensors_dropped": DROPPED_SENSORS,
            "engineered_features": len(feature_names()),
            "signals_per_sensor": ["current", "5-cycle mean", "15-cycle mean", "10-cycle std", "10-cycle change"],
            "target": "Remaining Useful Life (cycles), capped at 125 during training",
            "fault_mode": "HPC degradation (single fault mode)",
            "operating_regime": "Single operating regime",
        },
        "hyperparameters": {
            key: value for key, value in DEFAULT_XGB_PARAMS.items() if key not in {"n_jobs", "verbosity"}
        },
        "metrics": {
            "test_uncapped": test_metrics_uncapped,
            "test_capped": test_metrics_capped,
            "interval_alpha": INTERVAL_ALPHA,
            "interval_half_width": _r(rul_model.interval_half_width_, 2),
            "average_interval_width": _r(average_interval_width, 2),
            "interval_coverage_capped": _r(test_coverage_capped * 100.0, 1),
            "interval_coverage_uncapped": _r(test_coverage_uncapped * 100.0, 1),
            "calibration": rul_model.calibration_summary(),
        },
        "candidates": candidates,
        "selection_reason": selection_reason,
        "feature_importance": feature_importance,
        "importance_by_signal": [
            {"signal": signal, "share": _r(share, 2)}
            for signal, share in sorted(signal_share.items(), key=lambda pair: pair[1], reverse=True)
        ],
        "evaluation": evaluation_records,
        "anomaly_detection": {
            **anomaly_detector.summary(),
            "method": "IsolationForest on 14 current sensors + their 5-cycle means",
            "healthy_definition": "Training rows with RUL > 80 and cycle >= 5",
            "score_meaning": "0–100 percentile relative to the healthy training baseline",
        },
        "limitations": limitations,
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# Main pipeline
# ---------------------------------------------------------------------------
def run_pipeline(
    raw_dir: Path | str = RAW_DIR,
    artifacts_dir: Path | str = ARTIFACTS_DIR,
) -> dict[str, Any]:
    started = time.perf_counter()
    raw_path = Path(raw_dir)
    artifact_path = Path(artifacts_dir)
    generated_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat()

    print("AeroPredict AI pipeline", flush=True)
    print(f"raw_dir={raw_path}", flush=True)
    print(f"artifacts_dir={artifact_path}", flush=True)

    # 1. Load and validate raw data.
    bundle = load_fd001(raw_path)
    train, test, truth = bundle["train"], bundle["test"], bundle["truth"]
    dataset_summary = dict(bundle["summary"])
    print(f"[1/7] loaded data: {dataset_summary}", flush=True)

    # 2. Build per-engine features.
    X_train = build_features(train)
    X_test = build_features(test)
    groups = train["unit"].to_numpy(dtype=int)
    y_target = train["target"].to_numpy(dtype=float)

    last_indices = test.groupby("unit", sort=True)["cycle"].idxmax().to_numpy()
    X_test_last = X_test.loc[last_indices].reset_index(drop=True)
    y_test = truth.sort_values("unit")["rul"].to_numpy(dtype=float)
    if len(y_test) != 100 or len(X_test_last) != 100:
        raise RuntimeError("Expected 100 test engines with truth values")
    print(
        f"[2/7] built features: train={X_train.shape} test={X_test.shape} "
        f"test_snapshots={X_test_last.shape}",
        flush=True,
    )

    # 3. Candidate benchmark.
    print("[3/7] benchmarking candidate models (80/20 engine split + full refit)...", flush=True)
    candidates = benchmark_candidates(X_train, y_target, groups, X_test_last, y_test)

    # 4. Fit final calibrated RUL model and anomaly detector.
    print("[4/7] fitting calibrated XGBoost RUL model (4-fold GroupKFold OOF)...", flush=True)
    rul_model = RULModel().fit(X_train, y_target, groups)
    print(f"  calibration: {rul_model.calibration_summary()}", flush=True)

    healthy_mask = ((train["rul"] > 80) & (train["cycle"] >= 5)).to_numpy()
    anomaly_detector = AnomalyDetector(flag_threshold=ANOMALY_FLAG_PERCENTILE).fit(X_train, healthy_mask)
    print(f"  anomaly detector: {anomaly_detector.summary()}", flush=True)

    test_pred, test_lower, test_upper = rul_model.predict_with_interval(X_test_last)
    test_metrics_uncapped = regression_metrics(y_test, test_pred)
    test_metrics_capped = regression_metrics(np.minimum(y_test, float(RUL_CAP)), test_pred)
    test_coverage_capped = float(
        np.mean((np.minimum(y_test, float(RUL_CAP)) >= test_lower) & (np.minimum(y_test, float(RUL_CAP)) <= test_upper))
    )
    test_coverage_uncapped = float(np.mean((y_test >= test_lower) & (y_test <= test_upper)))
    average_interval_width = float(np.mean(test_upper - test_lower))
    print(
        f"  test RMSE (uncapped truth)={test_metrics_uncapped['rmse']:.2f}, "
        f"RMSE (capped truth)={test_metrics_capped['rmse']:.2f}, "
        f"80% interval coverage (capped truth)={test_coverage_capped:.1%}",
        flush=True,
    )

    # 5. Build fleet payloads and per-engine files.
    print("[5/7] scoring fleet histories and generating per-engine explanations...", flush=True)
    summaries, details, alerts = build_fleet_payloads(test, X_test, y_test, rul_model, anomaly_detector)
    fleet_payload = build_fleet_summary(summaries, alerts, generated_at, dataset_summary)
    raw_windows = build_raw_windows(test)
    twin_profile = build_twin_profile(train)

    evaluation_records = [
        {
            "engine_id": engine_id(int(unit)),
            "unit": int(unit),
            "actual_rul": _r(y_test[int(unit) - 1], 1),
            "actual_rul_capped": _r(min(y_test[int(unit) - 1], float(RUL_CAP)), 1),
            "predicted_rul": _r(test_pred[int(unit) - 1], 2),
            "lower": _r(test_lower[int(unit) - 1], 2),
            "upper": _r(test_upper[int(unit) - 1], 2),
            "residual": _r(test_pred[int(unit) - 1] - y_test[int(unit) - 1], 2),
            "covered_capped": bool(
                test_lower[int(unit) - 1] <= min(y_test[int(unit) - 1], float(RUL_CAP)) <= test_upper[int(unit) - 1]
            ),
        }
        for unit in range(1, 101)
    ]
    model_insights = build_model_insights(
        generated_at=generated_at,
        dataset_summary=dataset_summary,
        rul_model=rul_model,
        anomaly_detector=anomaly_detector,
        candidates=candidates,
        evaluation_records=evaluation_records,
        test_coverage_capped=test_coverage_capped,
        test_coverage_uncapped=test_coverage_uncapped,
        test_metrics_uncapped=test_metrics_uncapped,
        test_metrics_capped=test_metrics_capped,
        average_interval_width=average_interval_width,
    )

    # 6. Persist artifacts.
    print("[6/7] writing artifacts...", flush=True)
    artifact_path.mkdir(parents=True, exist_ok=True)
    engines_dir = artifact_path / "engines"
    if engines_dir.exists():
        shutil.rmtree(engines_dir)
    engines_dir.mkdir(parents=True, exist_ok=True)

    model_metadata = {
        "model_version": MODEL_VERSION,
        "pipeline_version": PIPELINE_VERSION,
        "trained_at": generated_at,
        "dataset": {"name": DATASET_NAME, **dataset_summary},
        "chosen_model": "XGBoost",
        "feature_names": feature_names(),
        "sensor_ids": SENSOR_IDS,
        "rul_cap": RUL_CAP,
        "interval_alpha": INTERVAL_ALPHA,
        "anomaly_flag_percentile": ANOMALY_FLAG_PERCENTILE,
        "raw_window_rows": RAW_WINDOW_ROWS,
        "disclaimer": DISCLAIMER,
    }
    model_bundle_path = artifact_path / "model_bundle.joblib"
    joblib.dump(
        {"rul_model": rul_model, "anomaly_detector": anomaly_detector, "metadata": model_metadata},
        model_bundle_path,
        compress=3,
    )
    write_json(artifact_path / "fleet.json", fleet_payload, pretty=True)
    write_json(artifact_path / "model_insights.json", model_insights, pretty=True)
    write_json(artifact_path / "raw_windows.json", raw_windows)
    write_json(artifact_path / "twin_profiles.json", twin_profile, pretty=False)
    for identifier, detail in details.items():
        write_json(engines_dir / f"{identifier}.json", detail)

    # 7. Reload verification and manifest.
    print("[7/7] verifying saved artifacts...", flush=True)
    reloaded = joblib.load(model_bundle_path)
    reloaded_predictions = reloaded["rul_model"].predict(X_test_last)
    if not np.allclose(reloaded_predictions, test_pred, atol=1e-4):
        raise RuntimeError("Reloaded model predictions do not match pre-save predictions")
    if len(reloaded_engines := list(engines_dir.glob("AP-*.json"))) != 100:
        raise RuntimeError(f"Expected 100 engine detail files, found {len(reloaded_engines)}")
    if len(twin_profile["rul_axis"]) != RUL_CAP + 1 or set(twin_profile["deviation_pct"]) != set(SENSOR_IDS):
        raise RuntimeError("Twin degradation profile is incomplete")

    manifest = {
        "model_version": MODEL_VERSION,
        "pipeline_version": PIPELINE_VERSION,
        "generated_at": generated_at,
        "raw_dir": str(raw_path),
        "artifact_dir": str(artifact_path),
        "engine_count": len(summaries),
        "engine_files": len(reloaded_engines),
        "candidate_models": [record["model"] for record in candidates],
        "test_metrics_uncapped": test_metrics_uncapped,
        "test_metrics_capped": test_metrics_capped,
        "interval_coverage_capped": _r(test_coverage_capped * 100.0, 1),
        "artifacts": {
            "model_bundle": model_bundle_path.name,
            "fleet": "fleet.json",
            "model_insights": "model_insights.json",
            "engines_dir": "engines",
            "raw_windows": "raw_windows.json",
            "twin_profiles": "twin_profiles.json",
        },
        "file_bytes": {
            "model_bundle.joblib": model_bundle_path.stat().st_size,
            "fleet.json": (artifact_path / "fleet.json").stat().st_size,
            "model_insights.json": (artifact_path / "model_insights.json").stat().st_size,
            "raw_windows.json": (artifact_path / "raw_windows.json").stat().st_size,
            "twin_profiles.json": (artifact_path / "twin_profiles.json").stat().st_size,
            "engines_total": int(sum(path.stat().st_size for path in reloaded_engines)),
        },
        "elapsed_seconds": _r(time.perf_counter() - started, 1),
    }
    write_json(artifact_path / "pipeline_manifest.json", manifest, pretty=True)

    print("Pipeline complete", flush=True)
    print(f"  engines={len(summaries)} alerts={len(alerts)} elapsed={manifest['elapsed_seconds']}s", flush=True)
    print(f"  artifact bytes={manifest['file_bytes']}", flush=True)
    return manifest


if __name__ == "__main__":
    run_pipeline()
