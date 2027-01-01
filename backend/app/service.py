"""Business logic and artifact access for the AeroPredict AI API."""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from . import __version__
from .config import (
    ANOMALY_FLAG_PERCENTILE,
    ARTIFACTS_DIR,
    DISCLAIMER,
    RAW_WINDOW_ROWS,
    RUL_CAP,
    SENSOR_IDS,
    STATUS_ORDER,
)
from .features import build_features
from .scoring import (
    build_recommendation,
    classify_status,
    health_index,
    maintenance_priority,
    risk_band,
)
from .twin import FAULT_LIBRARY, TwinSimulator, twin_options


class ArtifactsUnavailableError(RuntimeError):
    """Raised when the trained artifacts are missing or unreadable."""


class EngineNotFoundError(LookupError):
    """Raised when an engine ID is not present in the fleet."""


class InvalidQueryError(ValueError):
    """Raised when a filter parameter is invalid."""


SORT_KEYS: dict[str, str] = {
    "priority": "priority_index",
    "rul": "predicted_rul",
    "health": "health_index",
    "anomaly": "anomaly_score",
    "cycles": "observed_cycles",
    "engine": "engine_id",
    "registration": "registration",
}

RECOMMENDATION_CODE_ORDER = [
    "immediate_review",
    "priority_inspection",
    "schedule_maintenance",
    "plan_inspection",
    "routine_monitoring",
]

SCENARIO_NOTE = (
    "Sensitivity analysis only: the last N cycles of the selected sensors were shifted by the "
    "given percentages and passed through the saved model. This is not a physics simulation, "
    "a diagnosis, or a maintenance instruction."
)


def _r(value: float, digits: int = 2) -> float:
    return round(float(value), digits)


def normalize_engine_id(value: str) -> str:
    raw = str(value).strip().upper()
    if raw.isdigit():
        return f"AP-{int(raw):03d}"
    match = re.fullmatch(r"AP-?(\d{1,3})", raw)
    if match:
        return f"AP-{int(match.group(1)):03d}"
    return raw


def parse_status_filter(status: str | None) -> list[str]:
    if status is None or not status.strip():
        return []
    values = [part.strip().lower() for part in status.split(",") if part.strip()]
    invalid = [value for value in values if value not in STATUS_ORDER]
    if invalid:
        raise InvalidQueryError(
            f"Invalid status filter: {', '.join(invalid)}. Valid values are: {', '.join(STATUS_ORDER)}."
        )
    return list(dict.fromkeys(values))


class AeroPredictService:
    """Loads pipeline artifacts once and serves fleet, engine, maintenance and scenario data."""

    def __init__(self, artifacts_dir: Path | str = ARTIFACTS_DIR) -> None:
        self.artifacts_dir = Path(artifacts_dir)
        self._manifest: dict[str, Any] | None = None
        self._fleet: dict[str, Any] | None = None
        self._insights: dict[str, Any] | None = None
        self._raw_windows: dict[str, list[dict[str, Any]]] | None = None
        self._twin_profiles: dict[str, Any] | None = None
        self._bundle: dict[str, Any] | None = None
        self._engine_index: dict[str, dict[str, Any]] | None = None
        self._engine_details: dict[str, dict[str, Any]] = {}

    # ------------------------------------------------------------------
    # Artifact loading
    # ------------------------------------------------------------------
    def _read_json(self, relative_path: str) -> Any:
        path = self.artifacts_dir / relative_path
        if not path.is_file():
            raise ArtifactsUnavailableError(
                f"Missing artifact '{relative_path}'. Run `python scripts/train.py` from the backend directory."
            )
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ArtifactsUnavailableError(f"Could not read artifact '{relative_path}': {exc}") from exc

    def manifest(self) -> dict[str, Any]:
        if self._manifest is None:
            self._manifest = self._read_json("pipeline_manifest.json")
        return self._manifest

    def fleet(self) -> dict[str, Any]:
        if self._fleet is None:
            self._fleet = self._read_json("fleet.json")
        return self._fleet

    def insights(self) -> dict[str, Any]:
        if self._insights is None:
            self._insights = self._read_json("model_insights.json")
        return self._insights

    def raw_windows(self) -> dict[str, list[dict[str, Any]]]:
        if self._raw_windows is None:
            self._raw_windows = self._read_json("raw_windows.json")
        return self._raw_windows

    def twin_profiles(self) -> dict[str, Any]:
        if self._twin_profiles is None:
            self._twin_profiles = self._read_json("twin_profiles.json")
        return self._twin_profiles

    def bundle(self) -> dict[str, Any]:
        if self._bundle is None:
            path = self.artifacts_dir / "model_bundle.joblib"
            if not path.is_file():
                raise ArtifactsUnavailableError(
                    "Missing artifact 'model_bundle.joblib'. Run `python scripts/train.py` from the backend directory."
                )
            try:
                self._bundle = joblib.load(path)
            except Exception as exc:  # joblib/pickle can raise several exception types
                raise ArtifactsUnavailableError(f"Could not load model bundle: {exc}") from exc
        return self._bundle

    def engine_index(self) -> dict[str, dict[str, Any]]:
        if self._engine_index is None:
            self._engine_index = {engine["engine_id"]: engine for engine in self.fleet()["engines"]}
        return self._engine_index

    # ------------------------------------------------------------------
    # Read endpoints
    # ------------------------------------------------------------------
    def health(self) -> tuple[dict[str, Any], bool]:
        base = {
            "service": "AeroPredict AI API",
            "api_version": __version__,
            "artifacts_dir": str(self.artifacts_dir),
        }
        try:
            manifest = self.manifest()
            fleet = self.fleet()
            self.bundle()
            self.insights()
            self.raw_windows()
            self.twin_profiles()
        except ArtifactsUnavailableError as exc:
            return {**base, "status": "degraded", "artifacts_ready": False, "detail": str(exc)}, False
        return {
            **base,
            "status": "ok",
            "artifacts_ready": True,
            "model_version": manifest["model_version"],
            "generated_at": manifest["generated_at"],
            "engines": int(fleet["summary"]["total_engines"]),
            "alerts": int(fleet["summary"]["alert_count"]),
            "candidate_models": manifest["candidate_models"],
        }, True

    def overview(self) -> dict[str, Any]:
        fleet = self.fleet()
        insights = self.insights()
        selected = next(candidate for candidate in insights["candidates"] if candidate["selected"])
        metrics = insights["metrics"]
        model_card = {
            "model_version": insights["model_version"],
            "chosen_model": selected["model"],
            "model_type": insights["model_type"],
            "test_rmse": metrics["test_uncapped"]["rmse"],
            "test_mae": metrics["test_uncapped"]["mae"],
            "test_r2": metrics["test_uncapped"]["r2"],
            "test_nasa": metrics["test_uncapped"]["nasa"],
            "interval_coverage_capped": metrics["interval_coverage_capped"],
            "trained_at": insights["generated_at"],
        }
        return {**fleet, "model_card": model_card}

    def list_engines(
        self,
        search: str | None = None,
        statuses: list[str] | None = None,
        sort: str = "priority",
        order: str = "desc",
        page: int = 1,
        page_size: int = 20,
    ) -> dict[str, Any]:
        if sort not in SORT_KEYS:
            raise InvalidQueryError(f"Unsupported sort key. Valid keys: {', '.join(SORT_KEYS)}.")
        if order not in {"asc", "desc"}:
            raise InvalidQueryError("Order must be 'asc' or 'desc'.")

        engines = [dict(engine) for engine in self.fleet()["engines"]]
        if statuses:
            allowed = set(statuses)
            engines = [engine for engine in engines if engine["status"] in allowed]
        if search and search.strip():
            needle = search.strip().lower()
            engines = [
                engine
                for engine in engines
                if needle
                in " ".join(
                    str(engine.get(key, ""))
                    for key in ("engine_id", "registration", "position", "base", "status", "recommendation_title")
                ).lower()
            ]

        key = SORT_KEYS[sort]
        engines.sort(key=lambda engine: engine["engine_id"])
        engines.sort(key=lambda engine: engine[key], reverse=order == "desc")

        total = len(engines)
        pages = math.ceil(total / page_size) if total else 0
        start = (page - 1) * page_size
        items = engines[start : start + page_size]
        return {
            "items": items,
            "total": total,
            "page": page,
            "page_size": page_size,
            "pages": pages,
            "filters": {"search": search or "", "status": statuses or []},
            "sort": {"by": sort, "order": order},
        }

    def get_engine(self, engine_id: str) -> dict[str, Any]:
        identifier = normalize_engine_id(engine_id)
        if identifier in self._engine_details:
            return self._engine_details[identifier]
        if identifier not in self.engine_index():
            raise EngineNotFoundError(f"Engine '{engine_id}' was not found in the fleet.")
        relative_path = f"engines/{identifier}.json"
        path = self.artifacts_dir / relative_path
        if not path.is_file():
            raise ArtifactsUnavailableError(f"Missing engine detail file '{relative_path}'.")
        try:
            detail = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ArtifactsUnavailableError(f"Could not read engine detail '{relative_path}': {exc}") from exc
        detail["disclaimer"] = DISCLAIMER
        self._engine_details[identifier] = detail
        return detail

    def maintenance_queue(
        self,
        statuses: list[str] | None = None,
        max_rul: float | None = None,
        min_priority: float = 0.0,
        limit: int = 100,
    ) -> dict[str, Any]:
        fleet = self.fleet()
        engines = list(fleet["engines"])
        if statuses:
            allowed = set(statuses)
            engines = [engine for engine in engines if engine["status"] in allowed]
        if max_rul is not None:
            engines = [engine for engine in engines if engine["predicted_rul"] <= max_rul]
        if min_priority > 0:
            engines = [engine for engine in engines if engine["priority_index"] >= min_priority]

        engines.sort(key=lambda engine: (-engine["priority_index"], engine["predicted_rul"], engine["engine_id"]))
        filtered_total = len(engines)
        limited = engines[:limit]

        code_counts = {code: 0 for code in RECOMMENDATION_CODE_ORDER}
        for engine in engines:
            code = engine["recommendation_code"]
            if code in code_counts:
                code_counts[code] += 1

        items: list[dict[str, Any]] = []
        for rank, engine in enumerate(limited, start=1):
            detail = self.get_engine(engine["engine_id"])
            top_contributions = detail["explanation"]["top_contributions"]
            adverse = [
                item
                for item in top_contributions
                if float(item["shap"]) < 0
            ][:2]
            items.append(
                {
                    "rank": rank,
                    **engine,
                    "recommendation": detail["recommendation"],
                    "top_drivers": [
                        {
                            "label": item["label"],
                            "sensor": item["sensor"],
                            "tag": item["tag"],
                            "shap": item["shap"],
                        }
                        for item in (adverse or top_contributions[:2])
                    ],
                }
            )

        return {
            "generated_at": fleet["generated_at"],
            "total": filtered_total,
            "total_fleet": len(fleet["engines"]),
            "code_counts": code_counts,
            "items": items,
            "filters": {
                "status": statuses or [],
                "max_rul": max_rul,
                "min_priority": min_priority,
                "limit": limit,
            },
            "disclaimer": DISCLAIMER,
        }

    def model_insights(self) -> dict[str, Any]:
        insights = self.insights()
        return {**insights, "chosen_model": "XGBoost"}

    # ------------------------------------------------------------------
    # Data-driven digital twin
    # ------------------------------------------------------------------
    def twin_config(self) -> dict[str, Any]:
        return twin_options(self.twin_profiles())

    def run_twin(
        self,
        engine_id: str,
        horizon_cycles: int = 60,
        degradation_rate: float = 1.0,
        noise_scale: float = 1.0,
        injection: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        identifier = normalize_engine_id(engine_id)
        if identifier not in self.engine_index():
            raise EngineNotFoundError(f"Engine '{engine_id}' was not found in the fleet.")
        raw_by_engine = self.raw_windows()
        if identifier not in raw_by_engine:
            raise ArtifactsUnavailableError(f"No raw inference window is stored for engine '{identifier}'.")
        if not 15 <= int(horizon_cycles) <= 120:
            raise InvalidQueryError("horizon_cycles must be between 15 and 120.")
        if not 0.25 <= float(degradation_rate) <= 2.5:
            raise InvalidQueryError("degradation_rate must be between 0.25 and 2.5.")
        if not 0.0 <= float(noise_scale) <= 2.5:
            raise InvalidQueryError("noise_scale must be between 0.0 and 2.5.")

        validated_injection: dict[str, Any] | None = None
        if injection is not None:
            fault_id = str(injection.get("fault", "hpc_distress"))
            if fault_id not in FAULT_LIBRARY:
                raise InvalidQueryError(f"Unknown fault profile '{fault_id}'.")
            at_cycle = int(injection["at_cycle"])
            severity = float(injection["severity"])
            if not 1 <= at_cycle <= int(horizon_cycles):
                raise InvalidQueryError("injection.at_cycle must fall inside the simulated horizon.")
            if not 0.25 <= severity <= 2.5:
                raise InvalidQueryError("injection.severity must be between 0.25 and 2.5.")
            validated_injection = {"fault": fault_id, "at_cycle": at_cycle, "severity": severity}

        simulator = TwinSimulator(self.twin_profiles(), self.bundle())
        seed_record = self.engine_index()[identifier]
        return simulator.run(
            seed_record=seed_record,
            seed_window=raw_by_engine[identifier],
            engine_public=seed_record,
            horizon_cycles=int(horizon_cycles),
            degradation_rate=float(degradation_rate),
            noise_scale=float(noise_scale),
            injection=validated_injection,
        )

    # ------------------------------------------------------------------
    # Scenario inference
    # ------------------------------------------------------------------
    @staticmethod
    def _assess_features(
        features_window: pd.DataFrame,
        rul_model: Any,
        anomaly_detector: Any,
    ) -> dict[str, Any]:
        tail = features_window.tail(1)
        rul_array, lower_array, upper_array = rul_model.predict_with_interval(tail)
        rul = float(rul_array[0])
        lower = float(lower_array[0])
        upper = float(upper_array[0])
        anomaly_score = float(anomaly_detector.score(tail)[0])
        probabilities = {
            f"failure_probability_{horizon}": float(rul_model.failure_probability(rul, horizon)[0])
            for horizon in (10, 30, 60)
        }
        priority = maintenance_priority(rul, probabilities["failure_probability_30"], anomaly_score)
        return {
            "raw_rul": rul,
            "raw_lower": lower,
            "raw_upper": upper,
            "raw_anomaly": anomaly_score,
            "predicted_rul": _r(rul, 2),
            "rul_lower": _r(lower, 2),
            "rul_upper": _r(upper, 2),
            "health_index": health_index(rul),
            "status": classify_status(rul),
            "risk_band": risk_band(probabilities["failure_probability_30"]),
            "anomaly_score": _r(anomaly_score, 2),
            "anomaly_flag": bool(anomaly_score >= anomaly_detector.flag_threshold_percentile),
            "failure_probability_10": _r(probabilities["failure_probability_10"], 4),
            "failure_probability_30": _r(probabilities["failure_probability_30"], 4),
            "failure_probability_60": _r(probabilities["failure_probability_60"], 4),
            "priority_index": priority,
            "recommendation": build_recommendation(rul, anomaly_score),
        }

    def scenario(
        self,
        engine_id: str,
        adjustments: dict[str, float],
        window_cycles: int = 10,
    ) -> dict[str, Any]:
        identifier = normalize_engine_id(engine_id)
        if identifier not in self.engine_index():
            raise EngineNotFoundError(f"Engine '{engine_id}' was not found in the fleet.")
        raw_by_engine = self.raw_windows()
        if identifier not in raw_by_engine:
            raise ArtifactsUnavailableError(f"No raw inference window is stored for engine '{identifier}'.")
        if not 1 <= int(window_cycles) <= RAW_WINDOW_ROWS:
            raise InvalidQueryError(f"window_cycles must be between 1 and {RAW_WINDOW_ROWS}.")
        if not adjustments:
            raise InvalidQueryError("At least one sensor adjustment is required.")
        invalid_sensors = [sensor for sensor in adjustments if sensor not in SENSOR_IDS]
        if invalid_sensors:
            raise InvalidQueryError(f"Unknown sensor(s): {', '.join(invalid_sensors)}.")

        frame = pd.DataFrame(raw_by_engine[identifier]).sort_values("cycle").reset_index(drop=True)
        modified = frame.copy()
        start = len(modified) - int(window_cycles)
        for sensor, percent in adjustments.items():
            percent = float(percent)
            if not math.isfinite(percent) or abs(percent) > 25.0:
                raise InvalidQueryError("Each sensor adjustment must be a finite percentage between -25 and 25.")
            modified.loc[start:, sensor] = modified.loc[start:, sensor].astype(float) * (1.0 + percent / 100.0)

        baseline_features = build_features(frame)
        scenario_features = build_features(modified)
        bundle = self.bundle()
        rul_model = bundle["rul_model"]
        anomaly_detector = bundle["anomaly_detector"]

        baseline = self._assess_features(baseline_features, rul_model, anomaly_detector)
        scenario = self._assess_features(scenario_features, rul_model, anomaly_detector)

        explanation = rul_model.explain_row(scenario_features.tail(1), top_n=5)
        top_contributions = [
            {
                "feature": item["feature"],
                "sensor": item["sensor"],
                "tag": item["tag"],
                "label": item["label"],
                "shap": _r(float(item["shap"]), 3),
                "direction": item["direction"],
                "raw_value": _r(float(item["raw_value"]), 4),
            }
            for item in explanation["top_contributions"]
        ]

        def _strip_raw(assessment: dict[str, Any]) -> dict[str, Any]:
            return {key: value for key, value in assessment.items() if not key.startswith("raw_")}

        baseline_public = _strip_raw(baseline)
        scenario_public = _strip_raw(scenario)
        delta = {
            "predicted_rul": _r(scenario_public["predicted_rul"] - baseline_public["predicted_rul"], 2),
            "health_index": _r(scenario_public["health_index"] - baseline_public["health_index"], 1),
            "anomaly_score": _r(scenario_public["anomaly_score"] - baseline_public["anomaly_score"], 2),
            "failure_probability_30": _r(
                scenario_public["failure_probability_30"] - baseline_public["failure_probability_30"], 4
            ),
            "priority_index": _r(scenario_public["priority_index"] - baseline_public["priority_index"], 1),
        }

        return {
            "engine_id": identifier,
            "window_cycles": int(window_cycles),
            "adjustments": {sensor: _r(float(percent), 2) for sensor, percent in sorted(adjustments.items())},
            "baseline": baseline_public,
            "scenario": scenario_public,
            "delta": delta,
            "scenario_explanation": {
                "base_value": _r(float(explanation["base_value"]), 3),
                "raw_prediction": _r(float(explanation["raw_prediction"]), 3),
                "top_contributions": top_contributions,
            },
            "note": SCENARIO_NOTE,
            "disclaimer": DISCLAIMER,
        }
