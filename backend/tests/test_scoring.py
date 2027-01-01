from __future__ import annotations

import numpy as np
import pytest

from app.scoring import (
    build_recommendation,
    classify_status,
    failure_probability,
    health_index,
    maintenance_priority,
    risk_band,
    risk_metrics,
)


def test_health_index_bounds_and_monotonicity():
    values = [health_index(x) for x in (-10, 0, 10, 30, 60, 90, 125, 160)]
    assert values[0] == 0.0
    assert values[1] == 0.0
    assert values[-1] == 100.0
    assert values == sorted(values)
    assert 0.0 <= health_index(47) <= 100.0


def test_status_boundaries():
    assert classify_status(0) == "critical"
    assert classify_status(20) == "critical"
    assert classify_status(20.01) == "warning"
    assert classify_status(45) == "warning"
    assert classify_status(45.01) == "monitor"
    assert classify_status(80) == "monitor"
    assert classify_status(80.01) == "healthy"


def test_failure_probability_is_monotonic_and_bounded():
    residuals = np.linspace(-35, 35, 701)
    for horizon in (10, 30, 60):
        probabilities = [failure_probability(rul, horizon, residuals) for rul in (0, 15, 30, 60, 90, 125)]
        assert probabilities == sorted(probabilities, reverse=True)
    for rul in (10, 30, 60, 100):
        by_horizon = [failure_probability(rul, horizon, residuals) for horizon in (10, 30, 60)]
        assert by_horizon == sorted(by_horizon)
        assert all(0.0 < p < 1.0 for p in by_horizon)


def test_failure_probability_requires_residuals():
    with pytest.raises(ValueError):
        failure_probability(30, 30, [])


def test_failure_probability_reflects_overprediction_risk():
    residuals = np.linspace(-20, 20, 401)
    # At predicted RUL 30, failure within 30 cycles is around 50% for symmetric residuals.
    assert 0.45 < failure_probability(30, 30, residuals) < 0.55
    assert failure_probability(5, 30, residuals) > 0.9
    assert failure_probability(100, 30, residuals) < 0.01


def test_risk_bands():
    assert risk_band(0.8) == "high"
    assert risk_band(0.3) == "elevated"
    assert risk_band(0.1) == "moderate"
    assert risk_band(0.01) == "low"


def test_priority_orders_critical_above_healthy():
    critical = maintenance_priority(5, 0.95, 98)
    healthy = maintenance_priority(120, 0.01, 20)
    assert 0 <= healthy < critical <= 100
    assert maintenance_priority(-10, 2.0, 200) == 100.0


def test_recommendations_for_each_rul_band():
    assert build_recommendation(5, 50)["code"] == "immediate_review"
    assert build_recommendation(15, 50)["code"] == "priority_inspection"
    assert build_recommendation(30, 50)["code"] == "schedule_maintenance"
    assert build_recommendation(60, 50)["code"] == "plan_inspection"
    assert build_recommendation(110, 50)["code"] == "routine_monitoring"


def test_anomaly_note_is_added_for_non_urgent_engines():
    routine = build_recommendation(110, 50)
    flagged = build_recommendation(110, 99)
    assert routine["anomaly_flagged"] is False
    assert flagged["anomaly_flagged"] is True
    assert "abnormal sensor pattern" in flagged["detail"]
    assert flagged["tone"] == "healthy"


def test_recommendation_is_not_an_instruction():
    recommendation = build_recommendation(5, 50)
    assert "Before next dispatch" == recommendation["window"]
    assert "Escalate" in recommendation["detail"]


def test_risk_metrics_keys():
    residuals = np.linspace(-25, 25, 101)
    metrics = risk_metrics(40, residuals)
    assert set(metrics) == {
        "failure_probability_10",
        "failure_probability_30",
        "failure_probability_60",
    }
    assert metrics["failure_probability_10"] < metrics["failure_probability_60"]
