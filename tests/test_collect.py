from datetime import UTC, datetime

import pytest

from f1_dashboard.collect import (
    backfill_sessions,
    collect_session,
    collect_sessions,
    latest_race,
)
from f1_dashboard.openf1 import OpenF1Error


def race(key: int, date_end: str, cancelled: bool = False, name: str = "Race") -> dict:
    return {
        "session_key": key,
        "session_name": name,
        "is_cancelled": cancelled,
        "date_end": date_end,
    }


def test_latest_race_skips_cancelled_unfinished_and_non_race_sessions():
    sessions = [
        race(1, "2026-11-29T18:00:00+00:00"),
        race(2, "2026-12-06T15:00:00+00:00"),
        race(3, "2026-12-06T16:00:00+00:00", cancelled=True),
        race(4, "2026-12-06T17:00:00+00:00", name="Sprint"),
        race(5, "2027-03-08T06:00:00+00:00"),
    ]
    now = datetime(2026, 12, 7, tzinfo=UTC)

    assert latest_race(sessions, now)["session_key"] == 2


def test_backfill_takes_finished_weekend_sessions_newest_first_without_testing():
    sessions = [
        race(1, "2026-12-04T10:30:00+00:00", name="Practice 1"),
        race(2, "2026-12-06T15:00:00+00:00"),
        race(3, "2026-02-13T16:00:00+00:00", name="Day 3"),
        race(4, "2026-12-05T15:00:00+00:00", name="Qualifying", cancelled=True),
        race(5, "2027-03-08T06:00:00+00:00"),
        race(6, "2026-11-29T18:00:00+00:00", name="Sprint Qualifying"),
    ]
    now = datetime(2026, 12, 7, tzinfo=UTC)

    assert [s["session_key"] for s in backfill_sessions(sessions, now)] == [2, 1, 6]


class FakeOpenF1:
    """Answers every request; raises on call number `fail_at` to imitate a crash,
    and on every request for session `broken_session`."""

    def __init__(
        self, fail_at: int | None = None, broken_session: int | None = None
    ) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.fail_at = fail_at
        self.broken_session = broken_session

    def get_raw(self, endpoint: str, **params: int) -> bytes:
        self.calls.append((endpoint, params))
        if len(self.calls) == self.fail_at:
            raise ConnectionError("network dropped")
        if self.broken_session is not None and (
            params.get("session_key") == self.broken_session
        ):
            raise OpenF1Error("gave up after 6 attempts")
        if endpoint == "drivers":
            return b'[{"driver_number": 1}, {"driver_number": 44}]'
        return b"[]"


def test_a_crashed_run_resumes_and_a_finished_run_sends_nothing(tmp_path):
    session = {"session_key": 9, "meeting_key": 3}

    with pytest.raises(ConnectionError):
        collect_session(FakeOpenF1(fail_at=6), tmp_path, session)

    resumed = FakeOpenF1()
    written, skipped = collect_session(resumed, tmp_path, session)
    # 12 session-level files + car_data and location for 2 drivers = 16; 5 survived the crash
    assert (written, skipped) == (11, 5)
    assert len(resumed.calls) == 11

    again = FakeOpenF1()
    assert collect_session(again, tmp_path, session) == (0, 16)
    assert again.calls == []

    assert (tmp_path / "meetings" / "meeting_3.json").exists()
    assert (tmp_path / "laps" / "session_9.json").exists()
    assert (tmp_path / "car_data" / "session_9" / "driver_44.json").exists()
    assert not list(tmp_path.rglob(".*.tmp"))


def test_a_failed_session_is_reported_and_the_rest_are_still_collected(tmp_path):
    def session(key: int) -> dict:
        return {
            "session_key": key,
            "meeting_key": 3,
            "year": 2026,
            "location": "Yas Marina",
            "session_name": "Race",
        }

    lines = []
    written, skipped, failed = collect_sessions(
        FakeOpenF1(broken_session=9),
        tmp_path,
        [session(9), session(10)],
        report=lines.append,
    )

    assert [s["session_key"] for s in failed] == [9]
    assert (written, skipped) == (16, 0)
    assert (tmp_path / "car_data" / "session_10" / "driver_44.json").exists()
    assert "FAILED" in lines[0] and "session 9" in lines[0]
