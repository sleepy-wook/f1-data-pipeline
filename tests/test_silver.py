import json
from datetime import UTC, datetime

import pytest
from pyspark.sql import functions as F

from f1_dashboard.silver import (
    meetings_table,
    pit_table,
    spark_session,
    telemetry_for_session,
    telemetry_session_keys,
)


def test_telemetry_is_built_for_every_session_except_practice():
    names = [
        "Practice 1",
        "Practice 2",
        "Practice 3",
        "Sprint Qualifying",
        "Sprint",
        "Qualifying",
        "Race",
    ]
    sessions = [
        {"session_key": 20 - i, "session_name": name} for i, name in enumerate(names)
    ]

    assert telemetry_session_keys(sessions) == [14, 15, 16, 17]


# The rules of telemetry, on a session small enough to check by hand. Two cars, records
# every 0.5 s, then nothing for 3 s. Car 2's records start 0.5 s late. One record of car 1
# is from the day before, and one of its positions is (0, 0, 0).
def _at(seconds: float) -> str:
    whole, micros = divmod(round(seconds * 1_000_000), 1_000_000)
    return f"2026-01-01T12:00:{whole:02d}.{micros:06d}+00:00"


def _write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(rows))


@pytest.fixture(scope="module")
def telemetry(tmp_path_factory):
    bronze = tmp_path_factory.mktemp("bronze")
    _write(
        bronze / "sessions" / "session_1.json",
        [
            {
                "session_key": 1,
                "session_name": "Race",
                "date_start": "2026-01-01T12:00:00+00:00",
                "date_end": "2026-01-01T13:00:00+00:00",
            }
        ],
    )
    speeds = {0.0: 100, 0.5: 200, 1.0: 200, 4.0: 300, 4.5: 300}
    places = {
        0.0: (1000, 2000, 10),
        0.5: (2000, 2000, 10),
        1.0: (0, 0, 0),
        4.0: (5000, 2000, 10),
        4.5: (6000, 2000, 10),
    }
    for driver, first in ((1, 0.0), (2, 0.5)):
        car = [
            {
                "date": _at(s),
                "session_key": 1,
                "driver_number": driver,
                "speed": v,
                "n_gear": 3,
            }
            for s, v in speeds.items()
            if s >= first
        ]
        loc = [
            {
                "date": _at(s),
                "session_key": 1,
                "driver_number": driver,
                "x": x,
                "y": y,
                "z": z,
            }
            for s, (x, y, z) in places.items()
            if s >= first
        ]
        if driver == 1:
            car.append(
                {
                    "date": "2025-12-31T12:00:00.000000+00:00",
                    "session_key": 1,
                    "driver_number": 1,
                    "speed": 50,
                    "n_gear": 1,
                }
            )
        _write(bronze / "car_data" / "session_1" / f"driver_{driver}.json", car)
        _write(bronze / "location" / "session_1" / f"driver_{driver}.json", loc)
    spark = spark_session("test-telemetry", memory="1g")
    # seconds since the start are worked out in Spark: a collected timestamp comes back
    # in the machine's own time zone
    start = int(datetime(2026, 1, 1, 12, tzinfo=UTC).timestamp() * 1_000_000)
    table = telemetry_for_session(spark, bronze, 1)
    rows = table.withColumn("s", (F.unix_micros("t") - start) / 1_000_000).collect()
    spark.stop()
    return {(r.driver_number, r.s): r for r in rows}


@pytest.mark.spark
def test_values_between_two_records_are_interpolated(telemetry):
    assert telemetry[1, 0.25].speed == 150
    assert telemetry[1, 0.25].x == 1500


@pytest.mark.spark
def test_no_cells_are_made_across_a_gap_longer_than_two_seconds(telemetry):
    assert sorted(t for car, t in telemetry if car == 1) == [
        0.0,
        0.25,
        0.5,
        0.75,
        4.0,
        4.25,
    ]


@pytest.mark.spark
def test_a_car_that_starts_late_has_rows_with_nulls_until_it_does(telemetry):
    assert telemetry[2, 0.0].speed is None and telemetry[2, 0.25].speed is None
    assert telemetry[2, 0.5].speed == 200


@pytest.mark.spark
def test_a_record_from_another_day_is_left_out(telemetry):
    assert min(t for _, t in telemetry) == 0.0


@pytest.mark.spark
def test_position_zero_zero_zero_is_no_position(telemetry):
    assert telemetry[1, 0.75].x is None and telemetry[1, 0.75].y is None
    assert telemetry[1, 0.75].speed == 200


@pytest.mark.spark
def test_pit_stops_and_weekends_get_typed_times_and_keep_what_is_missing_as_null(
    tmp_path,
):
    _write(
        tmp_path / "sessions" / "session_1.json",
        [
            {
                "session_key": 1,
                "date_start": "2026-01-01T12:00:00+00:00",
                "date_end": "2026-01-01T13:00:00+00:00",
            }
        ],
    )
    stop = {"session_key": 1, "driver_number": 4, "lap_number": 20}
    _write(
        tmp_path / "pit" / "session_1.json",
        [
            # the two durations are always equal in the collected data; one is kept
            {
                **stop,
                "date": "2026-01-01T12:30:00+00:00",
                "lane_duration": 22.5,
                "pit_duration": 22.5,
                "stop_duration": 3,
            },
            {
                **stop,
                "lap_number": 40,
                "date": "2026-01-01T12:50:00+00:00",
                "lane_duration": None,
                "pit_duration": None,
                "stop_duration": None,
            },
            {
                **stop,
                "lap_number": 1,
                "date": "2025-12-30T12:00:00+00:00",
                "lane_duration": 20.0,
            },
        ],
    )
    _write(
        tmp_path / "pit" / "session_2.json", []
    )  # a session without stops is an empty file
    _write(
        tmp_path / "meetings" / "meeting_70.json",
        [
            {
                "meeting_key": 70,
                "meeting_name": "Abu Dhabi Grand Prix",
                "date_start": "2026-01-01T09:00:00+00:00",
            }
        ],
    )
    spark = spark_session("test-small-tables", memory="1g")
    pit = pit_table(spark, tmp_path)
    stops = {
        r.lap_number: r for r in pit.withColumn("minute", F.minute("date")).collect()
    }
    columns = pit.columns
    (weekend,) = (
        meetings_table(spark, tmp_path)
        .withColumn("hour", F.hour("date_start"))
        .collect()
    )
    spark.stop()
    assert "pit_duration" not in columns
    assert sorted(stops) == [20, 40]  # the record from another day is left out
    assert (stops[20].minute, stops[20].lane_duration, stops[20].stop_duration) == (
        30,
        22.5,
        3.0,
    )
    assert stops[40].lane_duration is None
    assert (weekend.meeting_key, weekend.meeting_name, weekend.hour) == (
        70,
        "Abu Dhabi Grand Prix",
        9,
    )
