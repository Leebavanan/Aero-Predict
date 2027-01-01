"""Step 2 validation: calibrated RUL, anomaly scores, SHAP and planning scores."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import RUL_CAP, STATUS_ORDER  # noqa: E402
from app.data import load_fd001  # noqa: E402
from app.features import build_features  # noqa: E402
from app.models import AnomalyDetector, RULModel  # noqa: E402
from app.scoring import (  # noqa: E402
    build_recommendation,
    classify_status,
    failure_probability,
    health_index,
    maintenance_priority,
    risk_band,
)


def metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    error = y_pred - y_true
    return {
        "rmse": float(np.sqrt(np.mean(error**2))),
        "mae": float(np.mean(np.abs(error))),
        "r2": float(1 - np.sum(error**2) / np.sum((y_true - np.mean(y_true)) ** 2)),
        "nasa": float(np.sum(np.where(error < 0, np.exp(-error / 13) - 1, np.exp(error / 10) - 1))),
        "bias": float(np.mean(error)),
    }


def main() -> None:
    started = time.time()
    bundle = load_fd001()
    train, test, truth = bundle["train"], bundle["test"], bundle["truth"]

    X_train = build_features(train)
    X_test = build_features(test)
    X_test_last = X_test.loc[test.groupby("unit", sort=True)["cycle"].idxmax()].reset_index(drop=True)
    y_test = truth.sort_values("unit")["rul"].to_numpy(dtype=float)
    y_test_capped = np.minimum(y_test, RUL_CAP)

    print("=== RUL model with engine-grouped conformal calibration ===")
    t = time.time()
    rul_model = RULModel().fit(X_train, train["target"].to_numpy(), train["unit"].to_numpy())
    cal = rul_model.calibration_summary()
    print(f"fit time: {time.time() - t:.1f}s | calibration: {cal}")
    pred, lower, upper = rul_model.predict_with_interval(X_test_last)
    print(f"test point metrics (uncapped truth): { {k: round(v, 2) for k, v in metrics(y_test, pred).items()} }")
    print(f"test point metrics (capped truth):   { {k: round(v, 2) for k, v in metrics(y_test_capped, pred).items()} }")
    covered_capped = float(np.mean((y_test_capped >= lower) & (y_test_capped <= upper)))
    covered_uncapped = float(np.mean((y_test >= lower) & (y_test <= upper)))
    width = float(np.mean(upper - lower))
    print(
        f"interval: half-width={rul_model.interval_half_width_:.2f} cycles, avg width={width:.2f}, "
        f"test coverage capped={covered_capped:.1%}, uncapped={covered_uncapped:.1%}"
    )

    print("\n=== Anomaly detector (healthy training baseline: RUL > 80, cycle >= 5) ===")
    healthy_mask = ((train["rul"] > 80) & (train["cycle"] >= 5)).to_numpy()
    anomaly = AnomalyDetector().fit(X_train, healthy_mask)
    print(f"summary: {anomaly.summary()}")
    anomaly_test = anomaly.score(X_test_last)
    last_df = test.loc[test.groupby("unit", sort=True)["cycle"].idxmax()].reset_index(drop=True)
    last_df["anomaly_score"] = anomaly_test
    last_df["actual_rul"] = y_test
    bins = [0, 20, 45, 80, 200]
    labels = ["critical (<=20)", "warning (21-45)", "monitor (46-80)", "healthy (>80)"]
    last_df["band"] = pd.cut(last_df["actual_rul"], bins=bins, labels=labels, include_lowest=True)
    summary = (
        last_df.groupby("band", observed=True)
        .agg(engines=("unit", "count"), median_anomaly=("anomaly_score", "median"), flagged=("anomaly_score", lambda s: int((s >= 95).sum())))
        .reset_index()
    )
    print(summary.to_string(index=False))

    print("\n=== Planning scores on 100 test engines ===")
    records = []
    for i, row in last_df.iterrows():
        p_rul = float(pred[i])
        p30 = failure_probability(p_rul, 30, rul_model.calibration_residuals_)
        priority = maintenance_priority(p_rul, p30, float(row["anomaly_score"]))
        recommendation = build_recommendation(p_rul, float(row["anomaly_score"]))
        records.append(
            {
                "engine": int(row["unit"]),
                "rul": round(p_rul, 1),
                "actual": int(row["actual_rul"]),
                "health": health_index(p_rul),
                "p30": round(p30, 3),
                "anomaly": round(float(row["anomaly_score"]), 1),
                "priority": priority,
                "status": classify_status(p_rul),
                "action": recommendation["title"],
            }
        )
    fleet = pd.DataFrame(records)
    print("status counts:", {status: int((fleet["status"] == status).sum()) for status in STATUS_ORDER})
    print("recommendation counts:", fleet["action"].value_counts().to_dict())
    print("priority range:", fleet["priority"].min(), "-", fleet["priority"].max())
    print(fleet.sort_values("priority", ascending=False).head(8).to_string(index=False))

    print("\n=== SHAP explanation sanity checks ===")
    order = np.argsort(pred)
    for index in (order[0], order[len(order) // 2], order[-1]):
        explanation = rul_model.explain_row(X_test_last.iloc[[index]], top_n=5)
        print(
            f"engine {int(last_df.loc[index, 'unit'])}: pred={explanation['prediction']:.1f}, "
            f"raw={explanation['raw_prediction']:.1f}, base={explanation['base_value']:.2f}, "
            f"gap={explanation['additivity_gap']:.5f}"
        )
        for item in explanation["top_contributions"]:
            print(f"   {item['label']:<42s} {item['shap']:+.2f} cycles ({item['direction']})")
        print("   sensor totals top 3:", [(g["tag"], round(g["shap"], 2)) for g in explanation["sensor_contributions"][:3]])

    print("\n=== Global feature importance (gain %, top 8) ===")
    for item in rul_model.feature_importance()[:8]:
        print(f"  {item['label']:<42s} {item['importance']:.2f}%")

    print(f"\nvalidation completed in {time.time() - started:.1f}s")


if __name__ == "__main__":
    main()
