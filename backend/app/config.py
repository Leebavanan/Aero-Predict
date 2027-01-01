"""Shared configuration for the AeroPredict AI backend."""
from __future__ import annotations

from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
ARTIFACTS_DIR = BACKEND_DIR / "artifacts"
FRONTEND_DIST_DIR = PROJECT_DIR / "frontend" / "dist"

DATASET_NAME = "NASA C-MAPSS FD001"
RANDOM_STATE = 42

# C-MAPSS FD001 has one operating regime and one fault mode (HPC degradation).
CMAPSS_COLUMNS = (
    ["unit", "cycle"]
    + [f"op{i}" for i in range(1, 4)]
    + [f"s{i}" for i in range(1, 22)]
)

# Sensors removed from modelling because they are constant or near-constant in FD001.
DROPPED_SENSORS = ["s1", "s5", "s6", "s10", "s16", "s18", "s19"]

SENSOR_IDS = ["s2", "s3", "s4", "s7", "s8", "s9", "s11", "s12", "s13", "s14", "s15", "s17", "s20", "s21"]

SENSOR_META: dict[str, dict[str, str]] = {
    "s2": {"code": "s2", "tag": "T24", "name": "LPC outlet temperature", "short": "LPC outlet temp", "unit": "°R"},
    "s3": {"code": "s3", "tag": "T30", "name": "HPC outlet temperature", "short": "HPC outlet temp", "unit": "°R"},
    "s4": {"code": "s4", "tag": "T50", "name": "LPT outlet temperature", "short": "LPT outlet temp", "unit": "°R"},
    "s7": {"code": "s7", "tag": "P30", "name": "HPC outlet pressure", "short": "HPC outlet pressure", "unit": "psia"},
    "s8": {"code": "s8", "tag": "Nf", "name": "Physical fan speed", "short": "Fan speed", "unit": "rpm"},
    "s9": {"code": "s9", "tag": "Nc", "name": "Physical core speed", "short": "Core speed", "unit": "rpm"},
    "s11": {"code": "s11", "tag": "Ps30", "name": "HPC outlet static pressure", "short": "HPC static pressure", "unit": "psia"},
    "s12": {"code": "s12", "tag": "phi", "name": "Fuel flow to Ps30 ratio", "short": "Fuel flow ratio", "unit": "pps/psi"},
    "s13": {"code": "s13", "tag": "NRf", "name": "Corrected fan speed", "short": "Corrected fan speed", "unit": "rpm"},
    "s14": {"code": "s14", "tag": "NRc", "name": "Corrected core speed", "short": "Corrected core speed", "unit": "rpm"},
    "s15": {"code": "s15", "tag": "BPR", "name": "Bypass ratio", "short": "Bypass ratio", "unit": "ratio"},
    "s17": {"code": "s17", "tag": "htBleed", "name": "Bleed enthalpy", "short": "Bleed enthalpy", "unit": "—"},
    "s20": {"code": "s20", "tag": "W31", "name": "HPT coolant bleed", "short": "HPT coolant bleed", "unit": "lbm/s"},
    "s21": {"code": "s21", "tag": "W32", "name": "LPT coolant bleed", "short": "LPT coolant bleed", "unit": "lbm/s"},
}

FEATURE_SIGNALS: list[tuple[str, str, str]] = [
    ("raw", "", "current reading"),
    ("mean5", "_mean5", "5-cycle mean"),
    ("mean15", "_mean15", "15-cycle mean"),
    ("std10", "_std10", "10-cycle volatility"),
    ("diff10", "_diff10", "10-cycle change"),
]

# Model target and operating thresholds.
RUL_CAP = 125
HEALTH_EXPONENT = 0.65
CRITICAL_RUL = 20
WARNING_RUL = 45
MONITOR_RUL = 80

# Conformal interval, anomaly and inference-window settings.
INTERVAL_ALPHA = 0.2
OOF_FOLDS = 4
ANOMALY_FLAG_PERCENTILE = 95.0
RAW_WINDOW_ROWS = 20

STATUS_ORDER = ["critical", "warning", "monitor", "healthy"]
STATUS_META = {
    "critical": {"label": "Critical", "description": "Predicted RUL is 20 cycles or fewer."},
    "warning": {"label": "Warning", "description": "Predicted RUL is between 21 and 45 cycles."},
    "monitor": {"label": "Monitor", "description": "Predicted RUL is between 46 and 80 cycles."},
    "healthy": {"label": "Healthy", "description": "Predicted RUL is above 80 cycles."},
}

DISCLAIMER = (
    "AeroPredict AI is a decision-support tool. It does not approve, defer, or direct "
    "maintenance or airworthiness actions. Qualified aviation maintenance personnel "
    "remain responsible for all inspections, repairs, and dispatch decisions."
)
