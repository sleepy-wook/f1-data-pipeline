"""Checks on a session f1-collect has put in bronze. Run after collecting: pytest -m live.

Reads the latest collected session under F1_BRONZE_ROOT (default ~/f1-data/bronze).
These check the collector (nothing missing, nothing cut short), not OpenF1's data quality:
bronze keeps whatever OpenF1 sent, and cleaning is silver's job.
"""

import os
from datetime import datetime
from pathlib import Path

import pytest

from f1_dashboard.collect import (
    DEFAULT_BRONZE_ROOT,
    Request,
    bronze_path,
    latest_collected_session,
    plan_requests,
    read_json,
)

pytestmark = pytest.mark.live
ROOT = Path(os.environ.get("F1_BRONZE_ROOT", DEFAULT_BRONZE_ROOT))


def load(endpoint: str, **params: int) -> list[dict]:
    return read_json(bronze_path(ROOT, Request(endpoint, params)))


@pytest.fixture(scope="module")
def session() -> dict:
    return latest_collected_session(ROOT)


@pytest.fixture(scope="module")
def key(session) -> int:
    return session["session_key"]


@pytest.fixture(scope="module")
def results(key) -> list[dict]:
    return load("session_result", session_key=key)


def test_every_planned_file_is_there_and_is_a_json_list(session, key):
    numbers = sorted({d["driver_number"] for d in load("drivers", session_key=key)})
    for request in plan_requests(session, numbers):
        assert isinstance(read_json(bronze_path(ROOT, request)), list), request


def test_every_starter_has_telemetry(key, results):
    starters = [r["driver_number"] for r in results if not r.get("dns")]
    assert starters
    for number in starters:
        for endpoint in ("car_data", "location"):
            assert load(endpoint, session_key=key, driver_number=number), (
                endpoint,
                number,
            )


def test_finishers_telemetry_reaches_their_last_lap(key, results):
    """A response cut short would stop before the car's last lap began."""
    finishers = [
        r["driver_number"]
        for r in results
        if not (r.get("dnf") or r.get("dns") or r.get("dsq"))
    ]
    laps = load("laps", session_key=key)
    for number in finishers:
        last_lap_start = max(
            datetime.fromisoformat(lap["date_start"])
            for lap in laps
            if lap["driver_number"] == number and lap.get("date_start")
        )
        for endpoint in ("car_data", "location"):
            rows = load(endpoint, session_key=key, driver_number=number)
            last_sample = max(datetime.fromisoformat(row["date"]) for row in rows)
            assert last_sample >= last_lap_start, (endpoint, number)
