"""Loading and basic validation for the NASA C-MAPSS FD001 files."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .config import CMAPSS_COLUMNS, RAW_DIR, RUL_CAP, SENSOR_IDS

TRAIN_FILE = "train_FD001.txt"
TEST_FILE = "test_FD001.txt"
RUL_FILE = "RUL_FD001.txt"


def _require_file(path: Path) -> Path:
    if not path.is_file():
        raise FileNotFoundError(
            f"Missing dataset file: {path}. Download the NASA C-MAPSS FD001 files into {path.parent}."
        )
    return path


def _read_cmapss(path: Path) -> pd.DataFrame:
    frame = pd.read_csv(_require_file(path), sep=r"\s+", header=None, names=CMAPSS_COLUMNS)
    frame["unit"] = frame["unit"].astype(int)
    frame["cycle"] = frame["cycle"].astype(int)
    for column in SENSOR_IDS:
        frame[column] = frame[column].astype("float32")
    return frame


def load_train_frame(raw_dir: Path | str = RAW_DIR) -> pd.DataFrame:
    """Load the 100 run-to-failure engines with uncapped and capped RUL targets."""
    raw_path = Path(raw_dir)
    frame = _read_cmapss(raw_path / TRAIN_FILE)
    max_cycle = frame.groupby("unit")["cycle"].transform("max")
    frame["rul"] = (max_cycle - frame["cycle"]).astype("float32")
    frame["target"] = frame["rul"].clip(upper=RUL_CAP).astype("float32")
    return frame.sort_values(["unit", "cycle"]).reset_index(drop=True)


def load_test_frame(raw_dir: Path | str = RAW_DIR) -> pd.DataFrame:
    """Load the 100 partial test trajectories."""
    raw_path = Path(raw_dir)
    return _read_cmapss(raw_path / TEST_FILE).sort_values(["unit", "cycle"]).reset_index(drop=True)


def load_test_truth(raw_dir: Path | str = RAW_DIR) -> pd.DataFrame:
    """Load the official ground-truth RUL for each test engine's final observed cycle."""
    raw_path = Path(raw_dir)
    truth = pd.read_csv(_require_file(raw_path / RUL_FILE), sep=r"\s+", header=None, names=["rul"])
    truth["unit"] = np.arange(1, len(truth) + 1)
    truth["rul"] = truth["rul"].astype(float)
    return truth[["unit", "rul"]]


def validate_fd001(train: pd.DataFrame, test: pd.DataFrame, truth: pd.DataFrame) -> dict[str, int]:
    """Fail quickly if the dataset is malformed or incomplete."""
    for name, frame in (("train", train), ("test", test)):
        if frame.empty:
            raise ValueError(f"{name} frame is empty")
        if frame[["unit", "cycle"] + SENSOR_IDS].isna().any().any():
            raise ValueError(f"{name} frame contains missing values in required columns")
        if frame.duplicated(["unit", "cycle"]).any():
            raise ValueError(f"{name} frame contains duplicate unit/cycle rows")
        max_cycles = frame.groupby("unit")["cycle"].max()
        min_cycles = frame.groupby("unit")["cycle"].min()
        if not (min_cycles == 1).all():
            raise ValueError(f"{name} engines must start at cycle 1")

    if train["unit"].nunique() != 100 or test["unit"].nunique() != 100:
        raise ValueError("Expected 100 engines in both FD001 train and test files")
    if len(truth) != 100 or sorted(truth["unit"].tolist()) != list(range(1, 101)):
        raise ValueError("RUL_FD001.txt must contain one row for each unit 1..100")

    return {
        "train_rows": int(len(train)),
        "test_rows": int(len(test)),
        "train_engines": int(train["unit"].nunique()),
        "test_engines": int(test["unit"].nunique()),
    }


def load_fd001(raw_dir: Path | str = RAW_DIR) -> dict[str, pd.DataFrame | dict[str, int]]:
    """Convenience loader used by training and validation scripts."""
    train = load_train_frame(raw_dir)
    test = load_test_frame(raw_dir)
    truth = load_test_truth(raw_dir)
    summary = validate_fd001(train, test, truth)
    return {"train": train, "test": test, "truth": truth, "summary": summary}
