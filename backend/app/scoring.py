"""Transparent decision-support scoring rules.

These functions convert model outputs into health, risk, priority and
recommendation fields. They are heuristics for planning support, not
airworthiness determinations.
"""
from __future__ import annotations

import math

import numpy as np

from .config import (
    ANOMALY_FLAG_PERCENTILE,
    CRITICAL_RUL,
    HEALTH_EXPONENT,
    MONITOR_RUL,
    RUL_CAP,
    WARNING_RUL,
)


def health_index(rul: float) -> float:
    """Map capped RUL (0..125 cycles) to a 0..100 health index.

    The curve is intentionally steeper near failure so small remaining-life
    changes close to the limit are more visible than changes early in life.
    """
    capped = float(np.clip(rul, 0.0, RUL_CAP))
    value = 100.0 * (capped / RUL_CAP) ** HEALTH_EXPONENT
    return round(float(np.clip(value, 0.0, 100.0)), 1)


def classify_status(rul: float) -> str:
    """Classify predicted RUL into an operational risk band."""
    if rul <= CRITICAL_RUL:
        return "critical"
    if rul <= WARNING_RUL:
        return "warning"
    if rul <= MONITOR_RUL:
        return "monitor"
    return "healthy"


def failure_probability(rul: float, horizon: int, residuals: np.ndarray | list[float]) -> float:
    """Estimate P(actual RUL <= horizon) from out-of-fold residuals.

    ``residuals`` are (actual - predicted) RUL values from engine-grouped
    out-of-fold validation. The event is ``residual <= horizon - predicted``.
    A small Laplace correction avoids reporting absolute 0% or 100%.
    """
    values = np.sort(np.asarray(residuals, dtype=float).ravel())
    if values.size == 0:
        raise ValueError("Calibration residuals are required for failure probabilities")
    threshold = float(horizon) - float(rul)
    count = int(np.searchsorted(values, threshold, side="right"))
    return float((count + 1.0) / (values.size + 2.0))


def risk_band(probability: float) -> str:
    """Convert a failure probability into a qualitative band for display."""
    if probability >= 0.6:
        return "high"
    if probability >= 0.25:
        return "elevated"
    if probability >= 0.08:
        return "moderate"
    return "low"


def maintenance_priority(rul: float, probability_30: float, anomaly_score: float) -> float:
    """Return a 0..100 priority index combining urgency, near-term risk and anomaly."""
    urgency = 1.0 - float(np.clip(rul, 0.0, RUL_CAP)) / RUL_CAP
    p30 = float(np.clip(probability_30, 0.0, 1.0))
    anomaly = float(np.clip(anomaly_score, 0.0, 100.0)) / 100.0
    score = 100.0 * (0.55 * urgency + 0.35 * p30 + 0.10 * anomaly)
    return round(float(np.clip(score, 0.0, 100.0)), 1)


def build_recommendation(
    rul: float,
    anomaly_score: float,
    anomaly_threshold: float = ANOMALY_FLAG_PERCENTILE,
) -> dict[str, str | bool]:
    """Generate a rule-based planning suggestion from predicted RUL.

    The text deliberately says "recommend" rather than instructing dispatch or
    maintenance actions. A qualified maintenance controller decides.
    """
    anomaly_flagged = anomaly_score >= anomaly_threshold

    if rul <= 10:
        code, title, window, tone = (
            "immediate_review",
            "Immediate maintenance review",
            "Before next dispatch",
            "critical",
        )
        detail = (
            "Predicted remaining life is 10 cycles or fewer. Escalate to maintenance "
            "control for inspection before further operation."
        )
    elif rul <= CRITICAL_RUL:
        code, title, window, tone = (
            "priority_inspection",
            "Priority inspection",
            "Within 5 cycles",
            "critical",
        )
        detail = (
            "Predicted remaining life is 20 cycles or fewer. Reserve inspection capacity "
            "and verify the degradation trend with maintenance control."
        )
    elif rul <= WARNING_RUL:
        code, title, window, tone = (
            "schedule_maintenance",
            "Schedule maintenance visit",
            "Within 15 cycles",
            "warning",
        )
        detail = (
            "The predicted maintenance horizon falls inside 45 cycles. Plan inspection "
            "capacity and review sensor trends at the next opportunity."
        )
    elif rul <= MONITOR_RUL:
        code, title, window, tone = (
            "plan_inspection",
            "Plan inspection",
            "Within 30 cycles",
            "monitor",
        )
        detail = (
            "Remaining life is inside the planning horizon. Increase monitoring "
            "frequency and review the engine at the next scheduled check."
        )
    else:
        code, title, window, tone = (
            "routine_monitoring",
            "Continue routine monitoring",
            "Next scheduled check",
            "healthy",
        )
        detail = "No near-term action is suggested by the model. Continue routine sensor reviews."

    if anomaly_flagged and tone in {"healthy", "monitor"}:
        detail += (
            " An abnormal sensor pattern was also flagged; verify data quality and inspect "
            "the dominant sensor trends."
        )

    return {
        "code": code,
        "title": title,
        "window": window,
        "detail": detail,
        "tone": tone,
        "anomaly_flagged": bool(anomaly_flagged),
    }


def risk_metrics(
    rul: float,
    residuals: np.ndarray | list[float],
    windows: tuple[int, ...] = (10, 30, 60),
) -> dict[str, float]:
    """Compute model-derived failure probabilities for several planning horizons."""
    return {f"failure_probability_{h}": failure_probability(rul, h, residuals) for h in windows}


def normal_cdf(x: float) -> float:
    """Standard normal CDF (kept for tests/diagnostics)."""
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))
