"""Pydantic request models for the AeroPredict AI API."""
from __future__ import annotations

import math

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .config import RAW_WINDOW_ROWS, SENSOR_IDS


class ScenarioRequest(BaseModel):
    """What-if sensitivity request.

    Percent adjustments are applied multiplicatively to the latest
    ``window_cycles`` rows of each selected sensor before rebuilding features
    and calling the saved RUL model.
    """

    engine_id: str = Field(
        ...,
        min_length=2,
        max_length=12,
        description="Engine identifier, for example AP-034",
        examples=["AP-034"],
    )
    adjustments: dict[str, float] = Field(
        ...,
        min_length=1,
        description="Map of sensor ID to percentage change applied to the latest window (range -25 to +25).",
        examples=[{"s4": 2.0, "s12": -1.5}],
    )
    window_cycles: int = Field(
        default=10,
        ge=1,
        le=RAW_WINDOW_ROWS,
        description=f"Number of latest cycles to shift (1..{RAW_WINDOW_ROWS}).",
    )

    @field_validator("engine_id")
    @classmethod
    def clean_engine_id(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("engine_id cannot be blank")
        return cleaned

    @field_validator("adjustments")
    @classmethod
    def validate_adjustments(cls, value: dict[str, float]) -> dict[str, float]:
        if not value:
            raise ValueError("At least one sensor adjustment is required")
        cleaned: dict[str, float] = {}
        for raw_sensor, raw_percent in value.items():
            sensor = str(raw_sensor).strip().lower()
            if sensor not in SENSOR_IDS:
                raise ValueError(
                    f"Unknown sensor '{raw_sensor}'. Valid sensors: {', '.join(SENSOR_IDS)}"
                )
            percent = float(raw_percent)
            if not math.isfinite(percent):
                raise ValueError(f"Adjustment for {sensor} must be finite")
            if abs(percent) > 25.0:
                raise ValueError(f"Adjustment for {sensor} must be between -25% and +25%")
            cleaned[sensor] = round(percent, 2)
        return cleaned


class TwinInjection(BaseModel):
    """Optional synthetic fault injection for the digital twin."""

    fault: Literal["hpc_distress"] = Field(
        default="hpc_distress",
        description="Fault profile to inject into the synthetic sensor stream.",
    )
    at_cycle: int = Field(
        ...,
        ge=1,
        le=120,
        description="Simulated cycle (1-based) at which the shock begins.",
    )
    severity: float = Field(
        default=1.0,
        ge=0.25,
        le=2.5,
        description="Multiplier applied to the fault profile's sensor shock percentages.",
    )


class TwinRunRequest(BaseModel):
    """Data-driven digital-twin simulation request."""

    engine_id: str = Field(
        ...,
        min_length=2,
        max_length=12,
        description="Fleet engine whose final raw window seeds the twin, for example AP-004.",
        examples=["AP-004"],
    )
    horizon_cycles: int = Field(
        default=60,
        ge=15,
        le=120,
        description="Number of synthetic cycles to generate and score.",
    )
    degradation_rate: float = Field(
        default=1.0,
        ge=0.25,
        le=2.5,
        description="Cycles of latent wear applied per simulated cycle.",
    )
    noise_scale: float = Field(
        default=1.0,
        ge=0.0,
        le=2.5,
        description="Multiplier on the FD001-derived sensor noise level.",
    )
    injection: TwinInjection | None = Field(
        default=None,
        description="Optional synthetic fault shock applied after at_cycle.",
    )

    @field_validator("engine_id")
    @classmethod
    def clean_twin_engine_id(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("engine_id cannot be blank")
        return cleaned

    @model_validator(mode="after")
    def validate_injection_horizon(self) -> "TwinRunRequest":
        if self.injection is not None and self.injection.at_cycle > self.horizon_cycles:
            raise ValueError("injection.at_cycle must be less than or equal to horizon_cycles")
        return self
