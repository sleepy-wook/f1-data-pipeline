"""Collect one OpenF1 session into bronze: each response saved as it came, one file per request.

Bronze layout (decided 2026-12-07):
    <root>/meetings/meeting_<meeting_key>.json
    <root>/<session endpoint>/session_<session_key>.json
    <root>/<driver endpoint>/session_<session_key>/driver_<driver_number>.json
"""

from __future__ import annotations

import argparse
import json
import os
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from f1_dashboard.openf1 import OpenF1Client

DEFAULT_BRONZE_ROOT = Path.home() / "f1-data" / "bronze"

# Taken once per session: small enough to fetch whole.
SESSION_ENDPOINTS = (
    "drivers",
    "laps",
    "position",
    "intervals",
    "pit",
    "race_control",
    "session_result",
    "weather",
    "championship_drivers",
    "championship_teams",
)
# Telemetry: one request per driver for the whole session. A whole race for one
# driver came back as one 5.6 MB response (car_data, 2026 Abu Dhabi, checked 2026-12-07),
# so no time windows are needed.
DRIVER_ENDPOINTS = ("car_data", "location")


@dataclass(frozen=True)
class Request:
    endpoint: str
    params: dict[str, int]


def latest_race(sessions: list[dict], now: datetime) -> dict:
    """The race that ended last before `now`, skipping cancelled ones."""
    finished = [
        s
        for s in sessions
        if s["session_name"] == "Race"
        and not s["is_cancelled"]
        and datetime.fromisoformat(s["date_end"]) < now
    ]
    if not finished:
        raise ValueError("no finished race session in the list")
    return max(finished, key=lambda s: datetime.fromisoformat(s["date_end"]))


def plan_requests(session: dict, driver_numbers: list[int]) -> list[Request]:
    key = session["session_key"]
    requests = [
        Request("meetings", {"meeting_key": session["meeting_key"]}),
        Request("sessions", {"session_key": key}),
    ]
    requests += [
        Request(endpoint, {"session_key": key}) for endpoint in SESSION_ENDPOINTS
    ]
    requests += [
        Request(endpoint, {"session_key": key, "driver_number": number})
        for endpoint in DRIVER_ENDPOINTS
        for number in sorted(driver_numbers)
    ]
    return requests


def bronze_path(root: Path, request: Request) -> Path:
    params = request.params
    if request.endpoint == "meetings":
        return root / "meetings" / f"meeting_{params['meeting_key']}.json"
    session_part = f"session_{params['session_key']}"
    if "driver_number" in params:
        return (
            root
            / request.endpoint
            / session_part
            / f"driver_{params['driver_number']}.json"
        )
    return root / request.endpoint / f"{session_part}.json"


def write_atomic(path: Path, body: bytes) -> None:
    """Write through a hidden temp file and rename, so a crash never leaves half a file.

    The leading dot also keeps Spark from reading a leftover temp file.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_bytes(body)
    os.replace(temp, path)


def read_json(path: Path) -> list[dict]:
    return json.loads(path.read_bytes())


def collect_session(client: OpenF1Client, root: Path, session: dict) -> tuple[int, int]:
    """Fetch every request of `session` that bronze does not have yet.

    Returns (files written, files already there). Files are never overwritten,
    so a rerun after a crash picks up where it stopped.
    """
    written = skipped = 0

    def fetch(request: Request) -> None:
        nonlocal written, skipped
        path = bronze_path(root, request)
        if path.exists():
            skipped += 1
            return
        write_atomic(path, client.get_raw(request.endpoint, **request.params))
        written += 1

    drivers = Request("drivers", {"session_key": session["session_key"]})
    fetch(drivers)
    numbers = {d["driver_number"] for d in read_json(bronze_path(root, drivers))}
    if not numbers:
        raise ValueError(f"session {session['session_key']} has no drivers in OpenF1")
    for request in plan_requests(session, sorted(numbers)):
        if request != drivers:
            fetch(request)
    return written, skipped


def latest_collected_session(root: Path) -> dict:
    sessions = [
        s
        for path in (root / "sessions").glob("session_*.json")
        for s in read_json(path)
    ]
    if not sessions:
        raise FileNotFoundError(
            f"no sessions under {root / 'sessions'}; run f1-collect first"
        )
    return max(sessions, key=lambda s: datetime.fromisoformat(s["date_end"]))


def describe(session: dict) -> str:
    return (
        f"session {session['session_key']} = {session['year']} "
        f"{session['location']} {session['session_name']}"
    )


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Collect one OpenF1 session into bronze."
    )
    parser.add_argument(
        "--session-key", type=int, help="default: the latest finished race"
    )
    parser.add_argument("--bronze-root", type=Path, default=DEFAULT_BRONZE_ROOT)
    args = parser.parse_args(argv)

    client = OpenF1Client()
    started = time.monotonic()
    if args.session_key is None:
        session = latest_race(
            client.get_json("sessions", session_name="Race"), datetime.now(UTC)
        )
    else:
        found = client.get_json("sessions", session_key=args.session_key)
        if not found:
            parser.error(f"OpenF1 has no session {args.session_key}")
        session = found[0]
    print(describe(session))

    written, skipped = collect_session(client, args.bronze_root, session)
    print(
        f"{written} files written, {skipped} already there, "
        f"{client.requests_sent} requests, {time.monotonic() - started:.0f}s -> {args.bronze_root}"
    )
