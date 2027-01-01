"""Data-driven digital twin simulation for AeroPredict AI.

This module builds a degradation profile from FD001 training run-to-failure
trajectories and uses it to generate synthetic sensor continuations for a
selected fleet engine. Every simulated cycle is scored sequentially (with
causal rolling features) by the saved RUL model and anomaly detector.

The simulation is an explicitly data-driven surrogate. It is NOT a physics-based
thermodynamic engine model and must not be used for certification or dispatch.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .config import (
    ANOMALY_FLAG_PERCENTILE,
    DISCLAIMER,
    MONITOR_RUL,
    RAW_WINDOW_ROWS,
    RANDOM_STATE,
    CRITICAL_RUL,
    RUL_CAP,
    SENSOR_IDS,
    SENSOR_META,
    WARNING_RUL,
)
from .features import build_features
from .scoring import (
    build_recommendation,
    classify_status,
    health_index,
    maintenance_priority,
    risk_band,
)

TWIN_PROFILE_VERSION = "1.0.0"
TWIN_SOURCE = "NASA C-MAPSS FD001 training run-to-failure trajectories"

# Synthetic fault profiles. Shock percentages are multiplicative offsets taken
# loosely from the dominant degraded-sensor directions in FD001. They exist to
# exercise the anomaly detector and alert logic, not to diagnose a real fault.
FAULT_LIBRARY: dict[str, dict[str, Any]] = {
    "hpc_distress": {
        "label": "HPC distress shock",
        "description": (
            "Abrupt upward shift in turbine temperatures and HPC static pressure with a "
            "bypass-ratio shift, followed by a short ramp. Approximates the strongest "
            "degradation directions seen in the FD001 training data."
        ),
        "shock_pct": {
            "s2": 0.25,
            "s3": 0.45,
            "s4": 0.95,
            "s11": 0.65,
            "s12": 0.20,
            "s15": 0.45,
        },
        "ramp_cycles": 3,
    }
}

TWIN_NOTE = (
    "Data-driven surrogate simulation only. Synthetic sensor cycles are generated from "
    "degradation profiles learned from FD001 training run-to-failure trajectories and "
    "scored cycle-by-cycle by the saved model, anomaly detector and planning rules. This "
    "is not a physics-based thermodynamic model, a diagnosis, or a certification test."
)

TWIN_PARAM_LIMITS = {
    "horizon_cycles": {"min": 15, "max": 120, "default": 60, "step": 5},
    "degradation_rate": {"min": 0.25, "max": 2.5, "default": 1.0, "step": 0.05},
    "noise_scale": {"min": 0.0, "max": 2.5, "default": 1.0, "step": 0.05},
    "injection_severity": {"min": 0.25, "max": 2.5, "default": 1.0, "step": 0.05},
}


def _r(value: float, digits: int = 2) -> float:
    return round(float(value), digits)


def _severity_rank(status: str) -> int:
    return {"healthy": 0, "monitor": 1, "warning": 2, "critical": 3}.get(status, 0)


def build_twin_profile(train: pd.DataFrame) -> dict[str, Any]:
    """Learn normalized sensor degradation curves from training run-to-failure data.

    For each training engine the raw sensor readings are divided by the engine's
    early-life (first 10 cycles) mean, smoothed with a 15-cycle rolling mean, and
    expressed as a percentage deviation. Curves are averaged by remaining useful
    life (RUL 0..125) and lightly smoothed. Sensor noise is estimated from robust
    early-life first differences.
    """
    required = {"unit", "cycle", *SENSOR_IDS}
    missing = sorted(required - set(train.columns))
    if missing:
        raise ValueError(f"Training data is missing columns for twin profile: {missing}")

    deviation_rows: list[pd.DataFrame] = []
    noise_samples: dict[str, list[np.ndarray]] = {sensor: [] for sensor in SENSOR_IDS}

    for _, group in train.groupby("unit", sort=True):
        ordered = group.sort_values("cycle")
        max_cycle = int(ordered["cycle"].max())
        base = ordered[SENSOR_IDS].iloc[:10].mean().astype(float)
        scale = base.abs().replace(0.0, np.nan)

        smoothed = ordered[SENSOR_IDS].astype(float).rolling(15, min_periods=1).mean()
        relative = (smoothed - base) / scale * 100.0
        relative["rul"] = max_cycle - ordered["cycle"].to_numpy(dtype=float)
        deviation_rows.append(relative[relative["rul"] <= float(RUL_CAP)])

        raw_relative = (ordered[SENSOR_IDS].astype(float) - base) / scale * 100.0
        window = raw_relative.iloc[: min(len(raw_relative), 80)]
        for sensor in SENSOR_IDS:
            diffs = window[sensor].diff().dropna().to_numpy(dtype=float)
            if diffs.size:
                noise_samples[sensor].append(diffs / math.sqrt(2.0))

    if not deviation_rows:
        raise ValueError("Training data is empty; cannot build twin profile")

    combined = pd.concat(deviation_rows, ignore_index=True)
    axis = list(range(0, RUL_CAP + 1))
    raw_profile: dict[int, dict[str, float]] = {}
    for rul in axis:
        near = combined[np.abs(combined["rul"] - rul) <= 2.0]
        if near.empty:
            nearest = (combined["rul"] - rul).abs().idxmin()
            near = combined.loc[[nearest]]
        raw_profile[rul] = near[SENSOR_IDS].mean().astype(float).to_dict()

    profile_frame = pd.DataFrame.from_dict(raw_profile, orient="index").sort_index()
    profile_frame = profile_frame.rolling(9, min_periods=1, center=True).mean()

    deviation_pct = {
        sensor: [_r(profile_frame.loc[rul, sensor], 4) for rul in axis] for sensor in SENSOR_IDS
    }
    noise_std_pct = {}
    for sensor in SENSOR_IDS:
        joined = np.concatenate(noise_samples[sensor]) if noise_samples[sensor] else np.array([0.0])
        noise_std_pct[sensor] = _r(float(np.nanstd(joined)), 4)

    return {
        "profile_version": TWIN_PROFILE_VERSION,
        "source": TWIN_SOURCE,
        "description": (
            "Mean normalized sensor deviation (% versus each training engine's first 10 cycles) "
            "by remaining useful life, smoothed over 9 RUL bins. Noise is the standard deviation "
            "of early-life cycle-to-cycle first differences."
        ),
        "sensor_ids": list(SENSOR_IDS),
        "rul_axis": axis,
        "smoothing_cycles": 15,
        "deviation_pct": deviation_pct,
        "noise_std_pct": noise_std_pct,
        "faults": [
            {
                "id": fault_id,
                "label": fault["label"],
                "description": fault["description"],
                "shock_pct": fault["shock_pct"],
                "ramp_cycles": fault["ramp_cycles"],
            }
            for fault_id, fault in FAULT_LIBRARY.items()
        ],
    }


def twin_options(profile: dict[str, Any]) -> dict[str, Any]:
    """Return public options and limits for the digital-twin simulator."""
    return {
        "sensors": [
            {
                "sensor": sensor,
                "tag": SENSOR_META[sensor]["tag"],
                "name": SENSOR_META[sensor]["name"],
                "short": SENSOR_META[sensor]["short"],
                "unit": SENSOR_META[sensor]["unit"],
            }
            for sensor in SENSOR_IDS
        ],
        "limits": TWIN_PARAM_LIMITS,
        "faults": [
            {
                "id": fault["id"],
                "label": fault["label"],
                "description": fault["description"],
                "shock_pct": fault["shock_pct"],
                "ramp_cycles": fault["ramp_cycles"],
            }
            for fault in profile["faults"]
        ],
        "anomaly_flag_threshold": ANOMALY_FLAG_PERCENTILE,
        "status_thresholds": {
            "critical": CRITICAL_RUL,
            "warning": WARNING_RUL,
            "monitor": MONITOR_RUL,
        },
        "profile": {
            "profile_version": profile["profile_version"],
            "source": profile["source"],
            "train_engines": 100,
        },
        "note": TWIN_NOTE,
        "disclaimer": DISCLAIMER,
    }


class TwinSimulator:
    """Generates a synthetic continuation and scores each cycle with the saved models."""

    def __init__(self, profile: dict[str, Any], bundle: dict[str, Any]) -> None:
        self.profile = profile
        self.rul_model = bundle["rul_model"]
        self.anomaly_detector = bundle["anomaly_detector"]
        self._axis = np.asarray(profile["rul_axis"], dtype=float)
        self._curve = np.column_stack(
            [np.asarray(profile["deviation_pct"][sensor], dtype=float) for sensor in SENSOR_IDS]
        )
        self._noise_std = np.asarray([profile["noise_std_pct"][sensor] for sensor in SENSOR_IDS], dtype=float)

    def _curve_at(self, remaining: float) -> np.ndarray:
        state = float(np.clip(remaining, 0.0, float(RUL_CAP)))
        low = int(np.floor(state))
        high = min(low + 1, int(RUL_CAP))
        fraction = state - low
        return self._curve[low] * (1.0 - fraction) + self._curve[high] * fraction

    def run(
        self,
        *,
        seed_record: dict[str, Any],
        seed_window: list[dict[str, Any]],
        horizon_cycles: int,
        degradation_rate: float,
        noise_scale: float,
        injection: dict[str, Any] | None = None,
        engine_public: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not seed_window:
            raise ValueError("A raw inference window is required to seed the twin")
        if injection is not None:
            fault_id = str(injection.get("fault", "hpc_distress"))
            if fault_id not in FAULT_LIBRARY:
                raise ValueError(f"Unknown fault profile '{fault_id}'")
            at_cycle = int(injection["at_cycle"])
            if at_cycle < 1 or at_cycle > horizon_cycles:
                raise ValueError("injection.at_cycle must fall inside the simulated horizon")
            severity = float(injection["severity"])
        else:
            fault_id = ""
            at_cycle = 0
            severity = 0.0

        frame = pd.DataFrame(seed_window).sort_values("cycle").reset_index(drop=True)
        seed_tail = frame.tail(RAW_WINDOW_ROWS).reset_index(drop=True)
        unit = int(seed_tail["unit"].iloc[0])
        last_cycle = int(seed_tail["cycle"].iloc[-1])
        seed_length = len(seed_tail)

        anchor = seed_tail[SENSOR_IDS].astype(float).tail(5).mean().to_numpy(dtype=float)
        seed_rul = float(
            np.clip(
                seed_record.get("predicted_rul", self.rul_model.predict(build_features(seed_tail).tail(1))[0]),
                0.0,
                float(RUL_CAP),
            )
        )
        base_curve = self._curve_at(seed_rul)

        latent_remaining = seed_rul
        rng = np.random.default_rng(RANDOM_STATE + unit * 101)
        rows: list[dict[str, Any]] = seed_tail.to_dict("records")
        fault = FAULT_LIBRARY.get(fault_id) if fault_id else None
        ramp_cycles = int(fault["ramp_cycles"]) if fault else 3
        shock = np.asarray(
            [float(fault["shock_pct"].get(sensor, 0.0)) if fault else 0.0 for sensor in SENSOR_IDS],
            dtype=float,
        )

        for step in range(1, horizon_cycles + 1):
            latent_remaining = max(0.0, latent_remaining - float(degradation_rate))
            curve_delta = self._curve_at(latent_remaining) - base_curve
            values = anchor * (1.0 + curve_delta / 100.0)

            if noise_scale > 0:
                values = values + anchor * (self._noise_std * float(noise_scale) / 100.0) * rng.standard_normal(len(SENSOR_IDS))

            if fault is not None and step >= at_cycle:
                ramp = min(1.0, (step - at_cycle + 1) / max(ramp_cycles, 1))
                values = values + anchor * (float(severity) * ramp) * shock / 100.0

            record: dict[str, Any] = {"unit": unit, "cycle": last_cycle + step}
            for index, sensor in enumerate(SENSOR_IDS):
                record[sensor] = float(values[index])
            rows.append(record)

        full_frame = pd.DataFrame(rows)
        features = build_features(full_frame)
        simulated_features = features.iloc[seed_length : seed_length + horizon_cycles].reset_index(drop=True)
        if len(simulated_features) != horizon_cycles:
            raise RuntimeError("Twin simulation produced an unexpected number of feature rows")

        predicted, lower, upper = self.rul_model.predict_with_interval(simulated_features)
        anomaly_scores = self.anomaly_detector.score(simulated_features)
        prob_10 = self.rul_model.failure_probability(predicted, 10)
        prob_30 = self.rul_model.failure_probability(predicted, 30)
        prob_60 = self.rul_model.failure_probability(predicted, 60)

        steps: list[dict[str, Any]] = []
        for index in range(horizon_cycles):
            step_number = index + 1
            rul_value = float(np.clip(predicted[index], 0.0, float(RUL_CAP)))
            lower_value = float(np.clip(lower[index], 0.0, float(RUL_CAP)))
            upper_value = float(np.clip(upper[index], 0.0, float(RUL_CAP)))
            anomaly_value = float(anomaly_scores[index])
            status = classify_status(rul_value)
            p30 = float(prob_30[index])
            recommendation = build_recommendation(rul_value, anomaly_value)
            steps.append(
                {
                    "step": step_number,
                    "cycle": last_cycle + step_number,
                    "predicted_rul": _r(rul_value, 2),
                    "rul_lower": _r(lower_value, 2),
                    "rul_upper": _r(upper_value, 2),
                    "health_index": health_index(rul_value),
                    "status": status,
                    "risk_band": risk_band(p30),
                    "anomaly_score": _r(anomaly_value, 2),
                    "anomaly_flag": bool(anomaly_value >= self.anomaly_detector.flag_threshold_percentile),
                    "failure_probability_10": _r(float(prob_10[index]), 4),
                    "failure_probability_30": _r(p30, 4),
                    "failure_probability_60": _r(float(prob_60[index]), 4),
                    "priority_index": maintenance_priority(rul_value, p30, anomaly_value),
                    "recommendation": recommendation,
                    "injected": bool(fault is not None and step_number >= at_cycle),
                }
            )

        events = self._build_events(
            steps=steps,
            seed_label=str(seed_record.get("engine_id", "engine")),
            injection=None
            if fault is None
            else {"fault": fault_id, "label": fault["label"], "at_cycle": at_cycle, "severity": severity},
            ramp_cycles=ramp_cycles,
        )

        sensor_history = {
            sensor: [_r(float(full_frame[sensor].iloc[seed_length + index]), 4) for index in range(horizon_cycles)]
            for sensor in SENSOR_IDS
        }
        sensor_baseline = {sensor: _r(float(anchor[index]), 4) for index, sensor in enumerate(SENSOR_IDS)}
        first = steps[0]
        final = steps[-1]
        public_seed = dict(engine_public or {})
        public_seed.pop("actual_rul", None)

        return {
            "engine": public_seed,
            "seed": {
                "engine_id": seed_record.get("engine_id"),
                "registration": seed_record.get("registration"),
                "position": seed_record.get("position"),
                "base": seed_record.get("base"),
                "last_cycle": last_cycle,
                "observed_cycles": int(seed_record.get("observed_cycles", seed_length)),
                "predicted_rul": _r(seed_rul, 2),
                "status": classify_status(seed_rul),
                "window_cycles": seed_length,
            },
            "config": {
                "horizon_cycles": int(horizon_cycles),
                "degradation_rate": _r(degradation_rate, 3),
                "noise_scale": _r(noise_scale, 3),
                "injection": None
                if fault is None
                else {
                    "fault": fault_id,
                    "label": fault["label"],
                    "at_cycle": at_cycle,
                    "severity": _r(severity, 3),
                },
            },
            "initial": first,
            "final": final,
            "steps": steps,
            "events": events,
            "sensor_history": sensor_history,
            "sensor_baseline": sensor_baseline,
            "profile": {
                "profile_version": self.profile["profile_version"],
                "source": self.profile["source"],
                "description": self.profile["description"],
            },
            "note": TWIN_NOTE,
            "disclaimer": DISCLAIMER,
        }

    @staticmethod
    def _build_events(
        *,
        steps: list[dict[str, Any]],
        seed_label: str,
        injection: dict[str, Any] | None,
        ramp_cycles: int,
    ) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        first = steps[0]
        horizon = len(steps)
        events.append(
            {
                "step": 1,
                "cycle": int(first["cycle"]),
                "type": "start",
                "severity": first["status"],
                "title": "Twin projection started",
                "detail": (
                    f"Cycle 1 of {horizon}: synthetic continuation seeded from {seed_label}'s final "
                    f"{RAW_WINDOW_ROWS}-cycle window. Starting predicted RUL {first['predicted_rul']:.1f} cycles."
                ),
            }
        )

        max_rank = _severity_rank(first["status"])
        flagged_in_log = False
        threshold_labels = {"monitor": "Monitor", "warning": "Warning", "critical": "Critical"}
        thresholds = {"monitor": MONITOR_RUL, "warning": WARNING_RUL, "critical": CRITICAL_RUL}
        quiet_steps = 4  # require a short clear streak before logging an anomaly recovery

        for index, step in enumerate(steps):
            step_number = int(step["step"])
            flag = bool(step["anomaly_flag"])

            if injection is not None and step_number == int(injection["at_cycle"]):
                events.append(
                    {
                        "step": step_number,
                        "cycle": int(step["cycle"]),
                        "type": "injection",
                        "severity": "warning",
                        "title": f"{injection['label']} injected",
                        "detail": (
                            f"Severity {injection['severity']:.2f}× applied over a {ramp_cycles}-cycle ramp, "
                            f"starting at simulated cycle {step_number}."
                        ),
                    }
                )

            rank = _severity_rank(step["status"])
            if step_number > 1 and rank > max_rank:
                max_rank = rank
                events.append(
                    {
                        "step": step_number,
                        "cycle": int(step["cycle"]),
                        "type": "status",
                        "severity": step["status"],
                        "title": f"Entered {threshold_labels[step['status']]} band",
                        "detail": (
                            f"Predicted RUL reached {step['predicted_rul']:.1f} cycles "
                            f"({threshold_labels[step['status']]} threshold ≤ {thresholds[step['status']]} cycles)."
                        ),
                    }
                )

            if flag and not flagged_in_log:
                flagged_in_log = True
                events.append(
                    {
                        "step": step_number,
                        "cycle": int(step["cycle"]),
                        "type": "anomaly",
                        "severity": "warning",
                        "title": "Anomaly flag raised",
                        "detail": (
                            f"IsolationForest score reached {step['anomaly_score']:.1f}/100 "
                            f"(flag threshold {ANOMALY_FLAG_PERCENTILE:.0f})."
                        ),
                    }
                )
            elif not flag and flagged_in_log:
                upcoming = steps[index : index + quiet_steps]
                if len(upcoming) == quiet_steps and not any(bool(item["anomaly_flag"]) for item in upcoming):
                    flagged_in_log = False
                    events.append(
                        {
                            "step": step_number,
                            "cycle": int(step["cycle"]),
                            "type": "anomaly",
                            "severity": "info",
                            "title": "Anomaly flag cleared",
                            "detail": (
                                f"Anomaly score eased to {step['anomaly_score']:.1f}/100 and stayed below the "
                                f"{ANOMALY_FLAG_PERCENTILE:.0f}th-percentile threshold for {quiet_steps} cycles."
                            ),
                        }
                    )

        return events
