"""Run the full reproducible AeroPredict AI training pipeline.

Usage (from anywhere):
    python backend/scripts/train.py
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import ARTIFACTS_DIR, RAW_DIR  # noqa: E402
from app.pipeline import run_pipeline  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Train AeroPredict AI and write backend artifacts.")
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR, help="Directory with FD001 text files")
    parser.add_argument("--artifacts-dir", type=Path, default=ARTIFACTS_DIR, help="Output directory")
    args = parser.parse_args()
    run_pipeline(raw_dir=args.raw_dir, artifacts_dir=args.artifacts_dir)


if __name__ == "__main__":
    main()
