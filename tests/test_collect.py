from datetime import UTC, datetime

import pytest

from f1_dashboard.collect import collect_session, latest_race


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


class FakeOpenF1:
    """Answers every request; raises on call number `fail_at` to imitate a crash."""

    def __init__(self, fail_at: int | None = None) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.fail_at = fail_at

    def get_raw(self, endpoint: str, **params: int) -> bytes:
        self.calls.append((endpoint, params))
        if len(self.calls) == self.fail_at:
            raise ConnectionError("network dropped")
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
