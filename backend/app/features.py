"""Feature engineering for C-MAPSS engine histories.

Every rolling calculation is performed per engine so that one engine's readings
never leak into another engine's features.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .config import FEATURE_SIGNALS, SENSOR_IDS, SENSOR_META

_REQUIRED_COLUMNS = ["unit", "cycle", *SENSOR_IDS]


def feature_names() -> list[str]:
    """Return engineered feature names in deterministic column order."""
    names: list[str] = []
    for sensor in SENSOR_IDS:
        for _, suffix, _ in FEATURE_SIGNALS:
            names.append(f"{sensor}{suffix}")
    return names


def build_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Build 70 per-engine rolling features for the informative FD001 sensors.

    The input is sorted by (unit, cycle) before calculation and the returned frame
    follows that sorted order with a clean RangeIndex.
    """
    missing = [column for column in _REQUIRED_COLUMNS if column not in frame.columns]
    if missing:
        raise ValueError(f"Missing required columns for feature engineering: {missing}")
    if frame.empty:
        raise ValueError("Cannot build features from an empty frame")

    ordered = frame[_REQUIRED_COLUMNS].sort_values(["unit", "cycle"]).reset_index(drop=True)
    grouped = ordered.groupby("unit", sort=False)
    out: dict[str, pd.Series] = {}

    for sensor in SENSOR_IDS:
        series = ordered[sensor].astype("float64")
        grouped_series = grouped[sensor]

        out[sensor] = series
        out[f"{sensor}_mean5"] = grouped_series.transform(
            lambda values: values.rolling(5, min_periods=1).mean()
        )
        out[f"{sensor}_mean15"] = grouped_series.transform(
            lambda values: values.rolling(15, min_periods=1).mean()
        )
        out[f"{sensor}_std10"] = grouped_series.transform(
            lambda values: values.rolling(10, min_periods=2).std()
        ).fillna(0.0)
        out[f"{sensor}_diff10"] = grouped_series.diff(10).fillna(0.0)

    result = pd.DataFrame(out, index=ordered.index, columns=feature_names()).astype("float32")
    if result.isna().any().any():
        raise ValueError("Feature engineering produced missing values")
    return result


def feature_metadata(name: str) -> dict[str, str]:
    """Explain a feature name in human-readable terms."""
    sensor = name.split("_", 1)[0]
    if sensor not in SENSOR_META:
        raise KeyError(f"Unknown sensor feature: {name}")
    meta = SENSOR_META[sensor]
    signal_key = "raw"
    suffix = ""
    for key, candidate_suffix, _ in FEATURE_SIGNALS:
        if name == f"{sensor}{candidate_suffix}":
            signal_key = key
            suffix = candidate_suffix
            break
    _, _, signal_label = next(item for item in FEATURE_SIGNALS if item[0] == signal_key)
    label = f"{meta['short']} · {signal_label}" if suffix else f"{meta['short']} ({sensor})"
    return {
        "feature": name,
        "sensor": sensor,
        "tag": meta["tag"],
        "sensor_name": meta["name"],
        "unit": meta["unit"],
        "signal": signal_key,
        "signal_label": signal_label,
        "label": label,
    }


def latest_rows_by_unit(features: pd.DataFrame, units: pd.Series | np.ndarray) -> pd.DataFrame:
    """Select the last feature row for each engine.

    ``features`` must be ordered like the output of :func:`build_features`, and
    ``units`` must be an equally long sequence of unit IDs.
    """
    units_array = np.asarray(units)
    if len(units_array) != len(features):
        raise ValueError("units and features must have the same length")
    working = features.copy()
    working["_unit"] = units_array
    indices = working.groupby("_unit", sort=True).tail(1).index
    result = features.loc[indices].reset_index(drop=True)
    return result
