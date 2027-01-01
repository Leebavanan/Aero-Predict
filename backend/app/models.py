"""Calibrated RUL regression, anomaly detection and SHAP explanations."""
from __future__ import annotations

from collections import defaultdict

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.ensemble import IsolationForest
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler

from .config import (
    ANOMALY_FLAG_PERCENTILE,
    INTERVAL_ALPHA,
    OOF_FOLDS,
    RANDOM_STATE,
    RUL_CAP,
    SENSOR_IDS,
    SENSOR_META,
)
from .features import feature_metadata
from .scoring import failure_probability

DEFAULT_XGB_PARAMS: dict[str, object] = {
    "n_estimators": 420,
    "learning_rate": 0.035,
    "max_depth": 4,
    "subsample": 0.85,
    "colsample_bytree": 0.8,
    "min_child_weight": 3,
    "reg_lambda": 1.5,
    "tree_method": "hist",
    "n_jobs": 2,
    "random_state": RANDOM_STATE,
    "verbosity": 0,
}


class RULModel:
    """XGBoost RUL regressor with engine-grouped conformal calibration.

    The point model is trained on RUL capped at 125 cycles. A 4-fold
    GroupKFold pass over training engines produces out-of-fold residuals that
    drive both the 80% prediction interval and the empirical failure-probability
    estimates.
    """

    def __init__(
        self,
        params: dict[str, object] | None = None,
        alpha: float = INTERVAL_ALPHA,
        n_splits: int = OOF_FOLDS,
        rul_cap: int = RUL_CAP,
        random_state: int = RANDOM_STATE,
    ) -> None:
        self.params = dict(DEFAULT_XGB_PARAMS if params is None else params)
        self.alpha = float(alpha)
        self.n_splits = int(n_splits)
        self.rul_cap = int(rul_cap)
        self.random_state = int(random_state)

        self.model_: xgb.XGBRegressor | None = None
        self.feature_names_: list[str] = []
        self.interval_half_width_: float = 0.0
        self.calibration_residuals_: np.ndarray = np.array([], dtype=float)
        self.oof_predictions_: np.ndarray = np.array([], dtype=float)
        self.oof_rmse_: float = float("nan")
        self.oof_mae_: float = float("nan")
        self.oof_r2_: float = float("nan")
        self.oof_coverage_: float = float("nan")

    def _check_fitted(self) -> None:
        if self.model_ is None:
            raise RuntimeError("RULModel is not fitted")

    def _align(self, X: pd.DataFrame | np.ndarray) -> pd.DataFrame:
        if not self.feature_names_:
            raise RuntimeError("RULModel is not fitted")
        if isinstance(X, pd.DataFrame):
            missing = [column for column in self.feature_names_ if column not in X.columns]
            if missing:
                raise ValueError(f"Missing model features: {missing[:5]}")
            return X[self.feature_names_].astype("float32")
        array = np.asarray(X, dtype="float32")
        if array.ndim == 1:
            array = array.reshape(1, -1)
        if array.ndim != 2 or array.shape[1] != len(self.feature_names_):
            raise ValueError(
                f"Expected {len(self.feature_names_)} features, received shape {array.shape}"
            )
        return pd.DataFrame(array, columns=self.feature_names_)

    def fit(self, X: pd.DataFrame, y: np.ndarray | pd.Series, groups: np.ndarray | pd.Series) -> "RULModel":
        if not isinstance(X, pd.DataFrame):
            raise TypeError("X must be a DataFrame with named features")
        if X.empty:
            raise ValueError("Cannot fit RULModel on an empty feature frame")
        if X.isna().any().any():
            raise ValueError("X contains missing values")

        y_values = np.clip(np.asarray(y, dtype=float).ravel(), 0.0, float(self.rul_cap))
        group_values = np.asarray(groups).ravel()
        if len(group_values) != len(y_values) or len(y_values) != len(X):
            raise ValueError("X, y and groups must have the same number of rows")

        unique_groups = np.unique(group_values)
        n_splits = min(self.n_splits, len(unique_groups))
        if n_splits < 2:
            raise ValueError("At least two engine groups are required for out-of-fold calibration")

        oof = np.zeros(len(X), dtype=float)
        splitter = GroupKFold(n_splits=n_splits)
        for fit_indices, val_indices in splitter.split(X, y_values, group_values):
            fold_model = xgb.XGBRegressor(**self.params)
            fold_model.fit(X.iloc[fit_indices], y_values[fit_indices])
            oof[val_indices] = np.clip(
                fold_model.predict(X.iloc[val_indices]).astype(float), 0.0, float(self.rul_cap)
            )

        residuals = y_values - oof
        absolute_residuals = np.abs(residuals)
        # Finite-sample conformal quantile.
        level = min(1.0, (1.0 - self.alpha) * (1.0 + 1.0 / max(len(absolute_residuals), 1)))
        self.interval_half_width_ = float(
            np.quantile(absolute_residuals, level, method="higher")
        )

        final_model = xgb.XGBRegressor(**self.params)
        final_model.fit(X, y_values)
        self.model_ = final_model
        self.feature_names_ = list(X.columns)
        self.oof_predictions_ = oof
        self.calibration_residuals_ = np.sort(residuals)
        self.oof_rmse_ = float(np.sqrt(mean_squared_error(y_values, oof)))
        self.oof_mae_ = float(mean_absolute_error(y_values, oof))
        self.oof_r2_ = float(r2_score(y_values, oof))
        self.oof_coverage_ = float(np.mean(absolute_residuals <= self.interval_half_width_))
        return self

    def predict_raw(self, X: pd.DataFrame | np.ndarray) -> np.ndarray:
        self._check_fitted()
        aligned = self._align(X)
        return np.asarray(self.model_.predict(aligned), dtype=float)  # type: ignore[union-attr]

    def predict(self, X: pd.DataFrame | np.ndarray) -> np.ndarray:
        """Predict RUL clipped to the operational range [0, 125] cycles."""
        return np.clip(self.predict_raw(X), 0.0, float(self.rul_cap))

    def interval_for_values(self, rul: np.ndarray | float) -> tuple[np.ndarray, np.ndarray]:
        values = np.asarray(rul, dtype=float)
        lower = np.clip(values - self.interval_half_width_, 0.0, float(self.rul_cap))
        upper = np.clip(values + self.interval_half_width_, 0.0, float(self.rul_cap))
        return lower, upper

    def predict_with_interval(
        self, X: pd.DataFrame | np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        rul = self.predict(X)
        lower, upper = self.interval_for_values(rul)
        return rul, lower, upper

    def failure_probability(self, rul: float | np.ndarray, horizon: int) -> np.ndarray:
        """Vectorised P(actual RUL <= horizon) using out-of-fold residuals."""
        self._check_fitted()
        values = np.atleast_1d(np.asarray(rul, dtype=float))
        result = np.array(
            [failure_probability(value, horizon, self.calibration_residuals_) for value in values],
            dtype=float,
        )
        return result

    def explain_row(
        self, X: pd.DataFrame | np.ndarray, row_index: int = 0, top_n: int = 8
    ) -> dict[str, object]:
        """Return SHAP contributions (in RUL cycles) for one feature row.

        Uses XGBoost's exact TreeSHAP contribution output. Positive values push
        the RUL prediction higher; negative values push it lower.
        """
        self._check_fitted()
        aligned = self._align(X).reset_index(drop=True)
        if row_index < 0 or row_index >= len(aligned):
            raise IndexError("row_index is outside the feature frame")

        row = aligned.iloc[[row_index]]
        booster = self.model_.get_booster()  # type: ignore[union-attr]
        dmatrix = xgb.DMatrix(row.to_numpy(dtype=np.float32), feature_names=self.feature_names_)
        contributions = np.asarray(booster.predict(dmatrix, pred_contribs=True), dtype=float)
        if contributions.ndim == 2:
            contributions = contributions[0]
        shap_values = contributions[:-1]
        base_value = float(contributions[-1])
        raw_prediction = float(booster.predict(dmatrix)[0])

        items: list[dict[str, object]] = []
        sensor_totals: dict[str, float] = defaultdict(float)
        for feature, value in zip(self.feature_names_, shap_values):
            meta = feature_metadata(feature)
            shap_value = float(value)
            sensor_totals[meta["sensor"]] += shap_value
            items.append(
                {
                    "feature": feature,
                    "sensor": meta["sensor"],
                    "tag": meta["tag"],
                    "sensor_name": meta["sensor_name"],
                    "signal": meta["signal"],
                    "signal_label": meta["signal_label"],
                    "label": meta["label"],
                    "shap": shap_value,
                    "direction": "increases" if shap_value >= 0 else "decreases",
                    "raw_value": float(row[feature].iloc[0]),
                }
            )

        top_items = sorted(items, key=lambda item: abs(float(item["shap"])), reverse=True)[:top_n]
        grouped = [
            {
                "sensor": sensor,
                "tag": SENSOR_META[sensor]["tag"],
                "sensor_name": SENSOR_META[sensor]["name"],
                "shap": float(value),
                "direction": "increases" if value >= 0 else "decreases",
            }
            for sensor, value in sorted(
                sensor_totals.items(), key=lambda pair: abs(pair[1]), reverse=True
            )
        ]
        point = float(np.clip(raw_prediction, 0.0, float(self.rul_cap)))
        lower, upper = self.interval_for_values(point)
        return {
            "raw_prediction": raw_prediction,
            "prediction": point,
            "lower": float(lower),
            "upper": float(upper),
            "base_value": base_value,
            "top_contributions": top_items,
            "sensor_contributions": grouped,
            "additivity_gap": float(abs(raw_prediction - (base_value + float(np.sum(shap_values))))),
        }

    def feature_importance(self) -> list[dict[str, object]]:
        """Global gain-based importance, normalised to sum to 100."""
        self._check_fitted()
        booster = self.model_.get_booster()  # type: ignore[union-attr]
        raw_scores = booster.get_score(importance_type="gain")
        values = np.array([float(raw_scores.get(name, 0.0)) for name in self.feature_names_])
        total = float(values.sum())
        normalized = values / total * 100.0 if total > 0 else np.zeros_like(values)
        rows: list[dict[str, object]] = []
        for name, share in zip(self.feature_names_, normalized):
            meta = feature_metadata(name)
            rows.append(
                {
                    "feature": name,
                    "sensor": meta["sensor"],
                    "tag": meta["tag"],
                    "label": meta["label"],
                    "sensor_name": meta["sensor_name"],
                    "signal": meta["signal"],
                    "importance": float(share),
                }
            )
        return sorted(rows, key=lambda item: float(item["importance"]), reverse=True)

    def calibration_summary(self) -> dict[str, float | int]:
        self._check_fitted()
        return {
            "interval_alpha": self.alpha,
            "interval_half_width": round(self.interval_half_width_, 3),
            "oof_folds": self.n_splits,
            "oof_rmse": round(self.oof_rmse_, 3),
            "oof_mae": round(self.oof_mae_, 3),
            "oof_r2": round(self.oof_r2_, 4),
            "oof_coverage": round(self.oof_coverage_, 4),
            "calibration_rows": int(self.calibration_residuals_.size),
        }


class AnomalyDetector:
    """IsolationForest trained on healthy early-life readings.

    The raw IsolationForest score is converted to a 0..100 fleet-calibrated
    percentile relative to healthy training data. The default flag threshold is
    the 95th percentile of that healthy baseline.
    """

    def __init__(
        self,
        flag_threshold: float = ANOMALY_FLAG_PERCENTILE,
        n_estimators: int = 200,
        random_state: int = RANDOM_STATE,
    ) -> None:
        self.flag_threshold_percentile = float(flag_threshold)
        self.n_estimators = int(n_estimators)
        self.random_state = int(random_state)
        self.feature_columns_: list[str] = []
        self.scaler_: StandardScaler | None = None
        self.iso_: IsolationForest | None = None
        self.calibration_scores_: np.ndarray = np.array([], dtype=float)
        self.healthy_rows_: int = 0

    def _check_fitted(self) -> None:
        if self.iso_ is None or self.scaler_ is None:
            raise RuntimeError("AnomalyDetector is not fitted")

    @staticmethod
    def default_columns() -> list[str]:
        columns: list[str] = []
        for sensor in SENSOR_IDS:
            columns.append(sensor)
            columns.append(f"{sensor}_mean5")
        return columns

    def _select(self, features: pd.DataFrame) -> np.ndarray:
        missing = [column for column in self.feature_columns_ if column not in features.columns]
        if missing:
            raise ValueError(f"Missing anomaly features: {missing[:5]}")
        return features[self.feature_columns_].to_numpy(dtype=np.float64)

    def fit(self, features: pd.DataFrame, healthy_mask: np.ndarray | pd.Series) -> "AnomalyDetector":
        mask = np.asarray(healthy_mask, dtype=bool).ravel()
        if len(mask) != len(features):
            raise ValueError("healthy_mask must have one entry per feature row")
        if mask.sum() < 100:
            raise ValueError("At least 100 healthy rows are required to fit the anomaly detector")
        if not isinstance(features, pd.DataFrame):
            raise TypeError("features must be a DataFrame")

        self.feature_columns_ = self.default_columns()
        healthy_values = features.loc[mask, self.feature_columns_].to_numpy(dtype=np.float64)
        if np.isnan(healthy_values).any():
            raise ValueError("Healthy rows contain missing anomaly features")

        scaler = StandardScaler().fit(healthy_values)
        scaled = scaler.transform(healthy_values)
        iso = IsolationForest(
            n_estimators=self.n_estimators,
            max_samples=min(512, len(scaled)),
            contamination="auto",
            random_state=self.random_state,
            n_jobs=1,
        )
        iso.fit(scaled)

        raw_scores = -iso.decision_function(scaled)
        self.scaler_ = scaler
        self.iso_ = iso
        self.calibration_scores_ = np.sort(raw_scores)
        self.healthy_rows_ = int(mask.sum())
        return self

    def decision_score(self, features: pd.DataFrame) -> np.ndarray:
        self._check_fitted()
        values = self._select(features)
        if np.isnan(values).any():
            raise ValueError("Anomaly features contain missing values")
        scaled = self.scaler_.transform(values)  # type: ignore[union-attr]
        return np.asarray(-self.iso_.decision_function(scaled), dtype=float)  # type: ignore[union-attr]

    def score(self, features: pd.DataFrame) -> np.ndarray:
        """Map raw anomaly scores to 0..100 percentiles of the healthy baseline."""
        self._check_fitted()
        raw_scores = self.decision_score(features)
        ranks = np.searchsorted(self.calibration_scores_, raw_scores, side="right")
        scores = ranks / max(len(self.calibration_scores_), 1) * 100.0
        return np.clip(scores, 0.0, 100.0)

    def flags(self, features: pd.DataFrame) -> np.ndarray:
        return self.score(features) >= self.flag_threshold_percentile

    def summary(self) -> dict[str, float | int]:
        self._check_fitted()
        return {
            "healthy_rows": self.healthy_rows_,
            "n_estimators": self.n_estimators,
            "flag_threshold": self.flag_threshold_percentile,
            "n_features": len(self.feature_columns_),
        }
