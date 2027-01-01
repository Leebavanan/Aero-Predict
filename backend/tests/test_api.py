from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def overview(client):
    response = client.get("/api/overview")
    assert response.status_code == 200
    return response.json()


def test_health_reports_ready_artifacts(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["artifacts_ready"] is True
    assert payload["engines"] == 100
    assert payload["model_version"] == "aeropredict-xgb-1.0.0"
    assert payload["candidate_models"] == ["Ridge", "ExtraTrees", "HistGradientBoosting", "XGBoost"]


def test_openapi_schema_lists_api_routes(client):
    response = client.get("/api/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    for path in (
        "/api/health",
        "/api/overview",
        "/api/engines",
        "/api/engines/{engine_id}",
        "/api/maintenance",
        "/api/model",
        "/api/scenario",
        "/api/twin/options",
        "/api/twin/run",
    ):
        assert path in paths


def test_overview_has_fleet_kpis_and_model_card(overview):
    assert overview["summary"]["total_engines"] == 100
    assert overview["summary"]["engines_need_attention"] == 24
    assert overview["summary"]["critical_count"] == 15
    assert overview["status_counts"] == {"critical": 15, "warning": 9, "monitor": 19, "healthy": 57}
    assert len(overview["engines"]) == 100
    assert len(overview["alerts"]) == overview["summary"]["alert_count"]
    assert len(overview["priority_queue"]) == 8
    assert overview["model_card"]["chosen_model"] == "XGBoost"
    assert overview["model_card"]["test_rmse"] > 0
    assert overview["disclaimer"]


def test_engine_list_default_pagination_and_priority_sort(client):
    response = client.get("/api/engines")
    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 100
    assert payload["page"] == 1
    assert payload["page_size"] == 20
    assert payload["pages"] == 5
    assert len(payload["items"]) == 20
    priorities = [engine["priority_index"] for engine in payload["items"]]
    assert priorities == sorted(priorities, reverse=True)
    assert payload["items"][0]["engine_id"] == "AP-034"
    assert payload["sort"] == {"by": "priority", "order": "desc"}


def test_engine_list_status_filter_and_search(client):
    critical = client.get("/api/engines", params={"status": "critical", "page_size": 100}).json()
    assert critical["total"] == 15
    assert all(engine["status"] == "critical" for engine in critical["items"])

    attention = client.get("/api/engines", params={"status": "critical,warning", "page_size": 100}).json()
    assert attention["total"] == 24
    assert {engine["status"] for engine in attention["items"]} == {"critical", "warning"}

    search = client.get("/api/engines", params={"search": "ap-034"}).json()
    assert search["total"] == 1
    assert search["items"][0]["engine_id"] == "AP-034"

    registration = client.get("/api/engines", params={"search": "N217"}).json()
    assert registration["total"] == 2
    assert {engine["registration"] for engine in registration["items"]} == {"N217AP"}

    base = client.get("/api/engines", params={"search": "atl", "page_size": 100}).json()
    assert base["total"] == 14
    assert all(engine["base"] == "ATL" for engine in base["items"])

    missing = client.get("/api/engines", params={"search": "no-such-engine"}).json()
    assert missing["total"] == 0
    assert missing["items"] == []
    assert missing["pages"] == 0


def test_engine_list_sorting_and_pagination(client):
    by_rul = client.get("/api/engines", params={"sort": "rul", "order": "asc", "page_size": 100}).json()
    ruls = [engine["predicted_rul"] for engine in by_rul["items"]]
    assert ruls == sorted(ruls)
    assert len(ruls) == 100

    by_id = client.get("/api/engines", params={"sort": "engine", "order": "asc", "page": 3, "page_size": 10}).json()
    assert [engine["engine_id"] for engine in by_id["items"]] == [f"AP-{unit:03d}" for unit in range(21, 31)]
    assert by_id["page"] == 3 and by_id["pages"] == 10

    beyond = client.get("/api/engines", params={"page": 99}).json()
    assert beyond["items"] == []
    assert beyond["total"] == 100


@pytest.mark.parametrize(
    "params",
    [
        {"status": "urgent"},
        {"status": "critical,unknown"},
        {"sort": "colour"},
        {"order": "sideways"},
        {"page": 0},
        {"page_size": 101},
    ],
)
def test_engine_list_rejects_invalid_parameters(client, params):
    response = client.get("/api/engines", params=params)
    assert response.status_code == 422


def test_engine_detail_matches_fleet_and_resolves_short_ids(client, overview):
    response = client.get("/api/engines/AP-034")
    assert response.status_code == 200
    detail = response.json()
    summary = next(engine for engine in overview["engines"] if engine["engine_id"] == "AP-034")
    assert detail["engine"] == summary
    assert detail["disclaimer"]
    assert len(detail["trajectories"]["cycles"]) == summary["observed_cycles"]
    assert len(detail["sensor_snapshot"]) == 14
    assert detail["sensor_snapshot"][0]["sensor"] == "s2"
    assert detail["explanation"]["top_contributions"]
    assert detail["explanation"]["additivity_gap"] < 0.01
    assert detail["recommendation"]["code"] == summary["recommendation_code"]
    assert "actual_rul" not in response.text

    short = client.get("/api/engines/ap-34")
    assert short.status_code == 200
    assert short.json()["engine"]["engine_id"] == "AP-034"

    numeric = client.get("/api/engines/34")
    assert numeric.status_code == 200
    assert numeric.json()["engine"]["engine_id"] == "AP-034"


def test_engine_detail_missing_ids_return_404(client):
    assert client.get("/api/engines/AP-999").status_code == 404
    assert client.get("/api/engines/not-an-engine").status_code == 404
    assert client.get("/api/engines/AP-999").json()["detail"]


def test_maintenance_queue_ranking_and_filters(client):
    response = client.get("/api/maintenance")
    assert response.status_code == 200
    queue = response.json()
    assert queue["total"] == 100
    assert queue["total_fleet"] == 100
    assert len(queue["items"]) == 100
    assert [item["rank"] for item in queue["items"]] == list(range(1, 101))
    priorities = [item["priority_index"] for item in queue["items"]]
    assert priorities == sorted(priorities, reverse=True)
    assert queue["items"][0]["engine_id"] == "AP-034"
    assert queue["items"][0]["recommendation"]["detail"]
    assert len(queue["items"][0]["top_drivers"]) >= 1
    assert sum(queue["code_counts"].values()) == 100
    assert queue["disclaimer"]

    critical = client.get("/api/maintenance", params={"status": "critical"}).json()
    assert critical["total"] == 15
    assert all(item["status"] == "critical" for item in critical["items"])
    assert all(item["predicted_rul"] <= 20 for item in critical["items"])

    filtered = client.get(
        "/api/maintenance",
        params={"status": "critical,warning", "max_rul": 20, "min_priority": 70, "limit": 3},
    ).json()
    assert len(filtered["items"]) == 3
    assert filtered["total"] >= 3
    assert all(
        item["status"] in {"critical", "warning"}
        and item["predicted_rul"] <= 20
        and item["priority_index"] >= 70
        for item in filtered["items"]
    )
    assert sum(filtered["code_counts"].values()) == filtered["total"]

    empty = client.get("/api/maintenance", params={"max_rul": 0}).json()
    assert empty["total"] == 0
    assert empty["items"] == []


@pytest.mark.parametrize(
    "params",
    [{"status": "bad"}, {"max_rul": 200}, {"max_rul": -1}, {"min_priority": 101}, {"limit": 0}, {"limit": 101}],
)
def test_maintenance_rejects_invalid_parameters(client, params):
    assert client.get("/api/maintenance", params=params).status_code == 422


def test_model_insights_endpoint(client):
    response = client.get("/api/model")
    assert response.status_code == 200
    payload = response.json()
    assert payload["chosen_model"] == "XGBoost"
    assert len(payload["candidates"]) == 4
    assert len(payload["evaluation"]) == 100
    assert len(payload["feature_importance"]) == 16
    assert payload["metrics"]["test_uncapped"]["rmse"] == pytest.approx(18.84, abs=0.05)
    assert payload["metrics"]["interval_coverage_capped"] == pytest.approx(81.0, abs=0.1)
    assert payload["feature_importance"][0]["importance"] >= payload["feature_importance"][1]["importance"]
    assert len(payload["limitations"]) >= 5
    assert payload["disclaimer"]


def test_scenario_zero_adjustment_reproduces_baseline(client, overview):
    response = client.post("/api/scenario", json={"engine_id": "AP-034", "adjustments": {"s12": 0.0}})
    assert response.status_code == 200
    payload = response.json()
    baseline = payload["baseline"]
    scenario = payload["scenario"]
    summary = next(engine for engine in overview["engines"] if engine["engine_id"] == "AP-034")
    assert payload["engine_id"] == "AP-034"
    assert payload["window_cycles"] == 10
    assert payload["adjustments"] == {"s12": 0.0}
    assert baseline["predicted_rul"] == pytest.approx(summary["predicted_rul"], abs=0.02)
    assert baseline["rul_lower"] == pytest.approx(summary["rul_lower"], abs=0.02)
    assert baseline["rul_upper"] == pytest.approx(summary["rul_upper"], abs=0.02)
    assert baseline["anomaly_score"] == pytest.approx(summary["anomaly_score"], abs=0.05)
    assert baseline["failure_probability_30"] == pytest.approx(summary["failure_probability_30"], abs=0.001)
    assert scenario == baseline
    assert payload["delta"] == {
        "predicted_rul": 0.0,
        "health_index": 0.0,
        "anomaly_score": 0.0,
        "failure_probability_30": 0.0,
        "priority_index": 0.0,
    }
    assert "Sensitivity analysis only" in payload["note"]
    assert payload["disclaimer"]


def test_scenario_nonzero_adjustments_are_deterministic_and_consistent(client):
    request = {
        "engine_id": "AP-034",
        "adjustments": {"s4": 3.0, "s12": -2.0},
        "window_cycles": 12,
    }
    first = client.post("/api/scenario", json=request)
    assert first.status_code == 200
    payload = first.json()
    second = client.post("/api/scenario", json=request)
    assert second.status_code == 200
    assert second.json() == payload

    baseline, scenario, delta = payload["baseline"], payload["scenario"], payload["delta"]
    assert payload["adjustments"] == {"s12": -2.0, "s4": 3.0}
    assert payload["window_cycles"] == 12
    assert scenario != baseline
    assert delta["predicted_rul"] == pytest.approx(scenario["predicted_rul"] - baseline["predicted_rul"], abs=0.011)
    assert delta["health_index"] == pytest.approx(scenario["health_index"] - baseline["health_index"], abs=0.11)
    assert delta["failure_probability_30"] == pytest.approx(
        scenario["failure_probability_30"] - baseline["failure_probability_30"], abs=0.00011
    )
    for key in ("predicted_rul", "rul_lower", "rul_upper", "anomaly_score", "health_index", "priority_index"):
        assert scenario[key] >= 0
    assert 0 <= scenario["predicted_rul"] <= 125
    assert scenario["rul_lower"] <= scenario["predicted_rul"] <= scenario["rul_upper"]
    assert 0 <= scenario["anomaly_score"] <= 100
    assert 0 <= scenario["failure_probability_30"] <= 1
    assert scenario["recommendation"]["title"]
    assert 1 <= len(payload["scenario_explanation"]["top_contributions"]) <= 5
    assert all("shap" in item and "label" in item for item in payload["scenario_explanation"]["top_contributions"])


def test_scenario_works_for_a_healthy_engine(client):
    response = client.post(
        "/api/scenario",
        json={"engine_id": "AP-100", "adjustments": {"s4": -1.0, "s15": 1.5}, "window_cycles": 20},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["window_cycles"] == 20
    assert payload["scenario"]["status"] in {"critical", "warning", "monitor", "healthy"}
    assert payload["baseline"]["predicted_rul"] > 0


@pytest.mark.parametrize(
    "body",
    [
        {"engine_id": "AP-034", "adjustments": {}},
        {"engine_id": "AP-034", "adjustments": {"s99": 1.0}},
        {"engine_id": "AP-034", "adjustments": {"s4": 25.1}},
        {"engine_id": "AP-034", "adjustments": {"s4": -25.1}},
        {"engine_id": "AP-034", "adjustments": {"s4": "abc"}},
        {"engine_id": "AP-034", "adjustments": {"s4": 1.0}, "window_cycles": 0},
        {"engine_id": "AP-034", "adjustments": {"s4": 1.0}, "window_cycles": 21},
        {"adjustments": {"s4": 1.0}},
    ],
)
def test_scenario_rejects_invalid_bodies(client, body):
    assert client.post("/api/scenario", json=body).status_code == 422


def test_scenario_unknown_engine_returns_404(client):
    for engine_id in ("AP-999", "unknown"):
        response = client.post("/api/scenario", json={"engine_id": engine_id, "adjustments": {"s4": 1.0}})
        assert response.status_code == 404
        assert response.json()["detail"]


def test_unknown_api_route_returns_json_404(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    assert response.json() == {"detail": "API endpoint not found."}


def test_twin_options_expose_limits_sensors_and_faults(client):
    response = client.get("/api/twin/options")
    assert response.status_code == 200
    payload = response.json()
    assert len(payload["sensors"]) == 14
    assert payload["sensors"][0]["sensor"] == "s2"
    assert payload["limits"]["horizon_cycles"] == {"min": 15, "max": 120, "default": 60, "step": 5}
    assert [fault["id"] for fault in payload["faults"]] == ["hpc_distress"]
    assert payload["anomaly_flag_threshold"] == 95.0
    assert payload["status_thresholds"] == {"critical": 20, "warning": 45, "monitor": 80}
    assert "not a physics-based" in payload["note"]
    assert payload["profile"]["profile_version"] == "1.0.0"
    assert payload["disclaimer"]


def test_twin_run_generates_cycle_by_cycle_scored_projection(client, overview):
    body = {"engine_id": "AP-004", "horizon_cycles": 60}
    response = client.post("/api/twin/run", json=body)
    assert response.status_code == 200
    payload = response.json()
    summary = next(engine for engine in overview["engines"] if engine["engine_id"] == "AP-004")
    assert payload["seed"]["engine_id"] == "AP-004"
    assert payload["seed"]["predicted_rul"] == summary["predicted_rul"]
    assert payload["seed"]["last_cycle"] == summary["last_cycle"]
    assert payload["seed"]["window_cycles"] == 20
    assert payload["config"] == {
        "horizon_cycles": 60,
        "degradation_rate": 1.0,
        "noise_scale": 1.0,
        "injection": None,
    }
    steps = payload["steps"]
    assert len(steps) == 60
    assert [step["step"] for step in steps] == list(range(1, 61))
    assert [step["cycle"] for step in steps] == [summary["last_cycle"] + offset for offset in range(1, 61)]
    assert payload["initial"] == steps[0]
    assert payload["final"] == steps[-1]
    valid_statuses = {"critical", "warning", "monitor", "healthy"}
    for step in steps:
        assert 0 <= step["predicted_rul"] <= 125
        assert 0 <= step["rul_lower"] <= step["predicted_rul"] + 0.02 <= step["rul_upper"] + 0.04
        assert step["rul_upper"] <= 125
        assert step["status"] in valid_statuses
        assert 0 <= step["health_index"] <= 100
        assert 0 <= step["anomaly_score"] <= 100
        assert step["anomaly_flag"] == (step["anomaly_score"] >= 95.0)
        assert step["failure_probability_10"] <= step["failure_probability_30"] <= step["failure_probability_60"]
        assert 0 <= step["failure_probability_30"] <= 1
        assert 0 <= step["priority_index"] <= 100
        assert step["recommendation"]["title"]
        assert step["injected"] is False

    assert payload["final"]["predicted_rul"] < payload["initial"]["predicted_rul"]
    assert payload["final"]["status"] == "warning"
    assert payload["initial"]["status"] == "healthy"
    assert set(payload["sensor_history"]) == {
        "s2", "s3", "s4", "s7", "s8", "s9", "s11", "s12", "s13", "s14", "s15", "s17", "s20", "s21"
    }
    assert all(len(values) == 60 for values in payload["sensor_history"].values())
    assert len(payload["sensor_baseline"]) == 14
    assert "actual_rul" not in response.text
    events = payload["events"]
    assert events[0]["type"] == "start" and events[0]["step"] == 1
    status_events = [event for event in events if event["type"] == "status"]
    assert any(event["title"] == "Entered Monitor band" for event in status_events)
    assert any(event["title"] == "Entered Warning band" for event in status_events)
    assert "not a physics-based" in payload["note"]
    assert payload["profile"]["source"].startswith("NASA C-MAPSS FD001")
    assert payload["disclaimer"]


def test_twin_run_is_deterministic(client):
    body = {"engine_id": "AP-013", "horizon_cycles": 45, "degradation_rate": 1.2, "noise_scale": 0.8}
    first = client.post("/api/twin/run", json=body)
    second = client.post("/api/twin/run", json=body)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json() == second.json()


def test_twin_injection_shifts_stream_and_logs_event(client):
    base_request = {"engine_id": "AP-013", "horizon_cycles": 60, "degradation_rate": 1.0, "noise_scale": 0.8}
    base = client.post("/api/twin/run", json=base_request).json()
    injected_request = {
        **base_request,
        "injection": {"fault": "hpc_distress", "at_cycle": 20, "severity": 1.8},
    }
    response = client.post("/api/twin/run", json=injected_request)
    assert response.status_code == 200
    injected = response.json()
    assert injected["config"]["injection"] == {
        "fault": "hpc_distress",
        "label": "HPC distress shock",
        "at_cycle": 20,
        "severity": 1.8,
    }
    assert [step["injected"] for step in injected["steps"][:19]] == [False] * 19
    assert all(step["injected"] for step in injected["steps"][19:])
    before = injected["steps"][:19]
    after = injected["steps"][19:]
    base_before = base["steps"][:19]
    base_after = base["steps"][19:]
    assert [step["predicted_rul"] for step in before] == [step["predicted_rul"] for step in base_before]
    assert injected["sensor_history"]["s4"][20] > base["sensor_history"]["s4"][20]
    assert max(step["anomaly_score"] for step in after) >= max(step["anomaly_score"] for step in base_after)
    assert injected["final"]["predicted_rul"] < base["final"]["predicted_rul"]
    assert injected["final"]["status"] == "warning"
    injection_events = [event for event in injected["events"] if event["type"] == "injection"]
    assert len(injection_events) == 1
    assert injection_events[0]["step"] == 20
    assert injection_events[0]["title"] == "HPC distress shock injected"


@pytest.mark.parametrize(
    "body",
    [
        {"engine_id": "AP-004", "horizon_cycles": 14},
        {"engine_id": "AP-004", "horizon_cycles": 121},
        {"engine_id": "AP-004", "degradation_rate": 0.1},
        {"engine_id": "AP-004", "degradation_rate": 2.6},
        {"engine_id": "AP-004", "noise_scale": -0.1},
        {"engine_id": "AP-004", "noise_scale": 2.6},
        {"engine_id": "AP-004", "injection": {"fault": "hpc_distress", "at_cycle": 0}},
        {"engine_id": "AP-004", "injection": {"fault": "hpc_distress", "at_cycle": 61}},
        {"engine_id": "AP-004", "injection": {"fault": "hpc_distress", "at_cycle": 10, "severity": 0.1}},
        {"engine_id": "AP-004", "injection": {"fault": "unknown_fault", "at_cycle": 10}},
        {"engine_id": "AP-004", "injection": {"fault": "hpc_distress", "at_cycle": 10, "severity": 2.6}},
        {"horizon_cycles": 60},
    ],
)
def test_twin_run_rejects_invalid_bodies(client, body):
    assert client.post("/api/twin/run", json=body).status_code == 422


def test_twin_run_unknown_engine_returns_404(client):
    response = client.post("/api/twin/run", json={"engine_id": "AP-999"})
    assert response.status_code == 404
    assert response.json()["detail"]


def test_cors_preflight_for_local_vite_dev_server(client):
    response = client.options(
        "/api/scenario",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
