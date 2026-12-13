"""Build silver parquet tables from bronze JSON with PySpark.

Tables this module writes (rules decided 2026-12-11):
    sessions        one row per session, dates as TIMESTAMP
    race_control    one row per message; rows equal except lap_number are merged
    session_result  one row per session and car; mixed-shape columns are split
    laps            one row per session, car and lap
    pit             one row per pit stop; the two equal duration columns become one
    meetings        one row per race weekend, with OpenF1's addresses of a flag and a circuit picture
    telemetry       one row per session, car and 0.25 s; non-practice sessions only,
                    partitioned by session_key

`drivers` and `position` are built in notebooks/01 and 02, not here.

Shared rules:
    - Integer columns are INT. Times are UTC.
    - Rows dated outside [scheduled start - 6 h, scheduled end + 6 h] are dropped
      (race_control, pit, car_data, location): bronze holds a few records from other days.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from f1_dashboard.collect import DEFAULT_BRONZE_ROOT

DEFAULT_SILVER_ROOT = Path.home() / "f1-data" / "silver"

# Telemetry is built for these sessions only; practice is left out (decided 2026-12-11).
TELEMETRY_SESSIONS = frozenset({"Race", "Sprint", "Qualifying", "Sprint Qualifying"})
GRID_MICROS = 250_000
# Two records further apart than this are not joined by interpolation, and the
# grid cells between them are not created.
MAX_GAP_MICROS = 2_000_000
WINDOW = "INTERVAL 6 HOURS"

SESSIONS_SCHEMA = (
    "session_key INT, session_type STRING, session_name STRING, date_start STRING, "
    "date_end STRING, meeting_key INT, circuit_key INT, circuit_short_name STRING, "
    "country_key INT, country_code STRING, country_name STRING, location STRING, "
    "gmt_offset STRING, year INT, is_cancelled BOOLEAN"
)
RACE_CONTROL_SCHEMA = (
    "meeting_key INT, session_key INT, date STRING, driver_number INT, lap_number INT, "
    "category STRING, flag STRING, scope STRING, sector INT, qualifying_phase INT, "
    "message STRING"
)
# position, duration and gap_to_leader come in several shapes (number, list of
# three, text), so they are read as raw text and parsed afterwards.
SESSION_RESULT_SCHEMA = (
    "session_key INT, meeting_key INT, driver_number INT, position STRING, "
    "number_of_laps INT, points DOUBLE, dnf BOOLEAN, dns BOOLEAN, dsq BOOLEAN, "
    "duration STRING, gap_to_leader STRING"
)
LAPS_SCHEMA = (
    "meeting_key INT, session_key INT, driver_number INT, lap_number INT, "
    "date_start STRING, lap_duration DOUBLE, duration_sector_1 DOUBLE, "
    "duration_sector_2 DOUBLE, duration_sector_3 DOUBLE, i1_speed INT, i2_speed INT, "
    "st_speed INT, is_pit_out_lap BOOLEAN, segments_sector_1 ARRAY<INT>, "
    "segments_sector_2 ARRAY<INT>, segments_sector_3 ARRAY<INT>"
)
# pit_duration is left out: in every collected record it equals lane_duration (checked 2026-12-13,
# 25,682 records). stop_duration, the time standing still, exists for races from 2024 on only.
PIT_SCHEMA = (
    "session_key INT, meeting_key INT, driver_number INT, lap_number INT, date STRING, "
    "lane_duration DOUBLE, stop_duration DOUBLE"
)
MEETINGS_SCHEMA = (
    "meeting_key INT, year INT, meeting_name STRING, meeting_official_name STRING, "
    "location STRING, country_key INT, country_code STRING, country_name STRING, "
    "country_flag STRING, circuit_key INT, circuit_short_name STRING, circuit_type STRING, "
    "circuit_image STRING, circuit_info_url STRING, gmt_offset STRING, date_start STRING, "
    "date_end STRING, is_cancelled BOOLEAN"
)
CAR_SCHEMA = (
    "date TIMESTAMP, session_key INT, meeting_key INT, driver_number INT, speed INT, "
    "throttle INT, brake INT, n_gear INT, rpm INT, drs INT"
)
LOCATION_SCHEMA = (
    "date TIMESTAMP, session_key INT, meeting_key INT, driver_number INT, "
    "x INT, y INT, z INT"
)


def telemetry_session_keys(sessions: list[dict]) -> list[int]:
    """Keys of the sessions telemetry is built for, oldest first."""
    return sorted(
        s["session_key"] for s in sessions if s["session_name"] in TELEMETRY_SESSIONS
    )


def spark_session(app: str, memory: str = "3g") -> SparkSession:
    spark = (
        SparkSession.builder.master("local[8]")
        .appName(app)
        .config("spark.driver.memory", memory)
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("ERROR")
    # Without this, timestamp literals and output are read in the machine's zone.
    spark.conf.set("spark.sql.session.timeZone", "UTC")
    # Overwriting one session's partition must not remove the others.
    spark.conf.set("spark.sql.sources.partitionOverwriteMode", "dynamic")
    return spark


def read_json(
    spark: SparkSession, schema: str, path: str, key: str = "session_key"
) -> DataFrame:
    return (
        spark.read.option("multiLine", True)
        .option("mode", "FAILFAST")
        .schema(schema)
        .json(path)
        # An empty file ("[]") comes back as one all-null row.
        .filter(f"{key} IS NOT NULL")
    )


def within_window(df: DataFrame, sessions: DataFrame, column: str) -> DataFrame:
    """Rows of `df` whose `column` lies within the session's schedule plus 6 hours."""
    schedule = sessions.select("session_key", "date_start", "date_end")
    return (
        df.join(schedule, "session_key")
        .filter(
            f"{column} >= date_start - {WINDOW} AND {column} <= date_end + {WINDOW}"
        )
        .drop("date_start", "date_end")
    )


def sessions_table(spark: SparkSession, bronze: Path) -> DataFrame:
    raw = read_json(spark, SESSIONS_SCHEMA, f"{bronze}/sessions/session_*.json")
    return raw.select(
        "session_key",
        "session_type",
        "session_name",
        F.to_timestamp("date_start").alias("date_start"),
        F.to_timestamp("date_end").alias("date_end"),
        "meeting_key",
        "circuit_key",
        "circuit_short_name",
        "country_key",
        "country_code",
        "country_name",
        "location",
        "gmt_offset",
        "year",
        "is_cancelled",
    )


def race_control_table(spark: SparkSession, bronze: Path) -> DataFrame:
    raw = read_json(spark, RACE_CONTROL_SCHEMA, f"{bronze}/race_control/session_*.json")
    typed = raw.select(
        "session_key",
        "meeting_key",
        F.to_timestamp("date").alias("date"),
        "category",
        "message",
        "flag",
        "scope",
        "sector",
        "driver_number",
        "lap_number",
        "qualifying_phase",
    )
    # A few messages arrive twice with only lap_number differing. Checked against
    # laps (session 9133): the smaller number is the lap the message belongs to.
    others = [c for c in typed.columns if c != "lap_number"]
    merged = typed.groupBy(*others).agg(F.min("lap_number").alias("lap_number"))
    return within_window(merged, sessions_table(spark, bronze), "date")


def session_result_table(spark: SparkSession, bronze: Path) -> DataFrame:
    raw = read_json(
        spark, SESSION_RESULT_SCHEMA, f"{bronze}/session_result/session_*.json"
    )
    # Qualifying rows hold a list of three (Q1, Q2, Q3); other sessions one number.
    parsed = raw.withColumn(
        "d",
        F.when(
            F.col("duration").startswith("["),
            F.from_json("duration", "array<double>"),
        ),
    ).withColumn(
        "g",
        F.when(
            F.col("gap_to_leader").startswith("["),
            F.from_json("gap_to_leader", "array<double>"),
        ),
    )
    return parsed.select(
        "session_key",
        "meeting_key",
        "driver_number",
        # One row holds the text "RT" instead of a number; it becomes NULL.
        F.expr("try_cast(position AS INT)").alias("position"),
        "number_of_laps",
        "points",
        "dnf",
        "dns",
        "dsq",
        F.when(F.col("d").isNull(), F.expr("try_cast(duration AS DOUBLE)")).alias(
            "duration"
        ),
        F.col("d")[0].alias("q1"),
        F.col("d")[1].alias("q2"),
        F.col("d")[2].alias("q3"),
        F.when(F.col("g").isNull(), F.expr("try_cast(gap_to_leader AS DOUBLE)")).alias(
            "gap"
        ),
        # "+1 LAP", "+2 LAPS": cars that finished one or more laps behind.
        F.expr(
            "try_cast(nullif(regexp_extract(gap_to_leader, '^[+]([0-9]+) LAPS?$', 1), '')"
            " AS INT)"
        ).alias("gap_laps"),
        F.col("g")[0].alias("gap_q1"),
        F.col("g")[1].alias("gap_q2"),
        F.col("g")[2].alias("gap_q3"),
    )


def laps_table(spark: SparkSession, bronze: Path) -> DataFrame:
    raw = read_json(spark, LAPS_SCHEMA, f"{bronze}/laps/session_*.json")
    return raw.select(
        "session_key",
        "meeting_key",
        "driver_number",
        "lap_number",
        F.to_timestamp("date_start").alias("date_start"),
        "lap_duration",
        "duration_sector_1",
        "duration_sector_2",
        "duration_sector_3",
        "i1_speed",
        "i2_speed",
        "st_speed",
        "is_pit_out_lap",
        "segments_sector_1",
        "segments_sector_2",
        "segments_sector_3",
    )


def pit_table(spark: SparkSession, bronze: Path) -> DataFrame:
    """`date` is the moment the car leaves the pit lane, `lane_duration` how long it was in it."""
    raw = read_json(spark, PIT_SCHEMA, f"{bronze}/pit/session_*.json")
    typed = raw.select(
        "session_key",
        "meeting_key",
        "driver_number",
        "lap_number",
        F.to_timestamp("date").alias("date"),
        "lane_duration",
        "stop_duration",
    )
    return within_window(typed, sessions_table(spark, bronze), "date")


def meetings_table(spark: SparkSession, bronze: Path) -> DataFrame:
    raw = read_json(
        spark, MEETINGS_SCHEMA, f"{bronze}/meetings/meeting_*.json", "meeting_key"
    )
    return raw.select(
        "meeting_key",
        "year",
        "meeting_name",
        "meeting_official_name",
        "location",
        "country_key",
        "country_code",
        "country_name",
        "country_flag",
        "circuit_key",
        "circuit_short_name",
        "circuit_type",
        "circuit_image",
        "circuit_info_url",
        "gmt_offset",
        F.to_timestamp("date_start").alias("date_start"),
        F.to_timestamp("date_end").alias("date_end"),
        "is_cancelled",
    )


SMALL_TABLES = {
    "sessions": sessions_table,
    "race_control": race_control_table,
    "session_result": session_result_table,
    "laps": laps_table,
    "pit": pit_table,
    "meetings": meetings_table,
}


def _with_missing_rows(records: DataFrame) -> DataFrame:
    """Every (time, car) pair of the session; a car with no record at a time gets NULLs.

    All cars of a session share the same record times, except where one car's
    records start late. Without these rows the grid cells of that car would
    silently disappear, or be interpolated over the wrong interval.
    """
    times = records.select("session_key", "date").distinct()
    cars = records.select("session_key", "driver_number").distinct()
    return times.join(cars, "session_key").join(
        records, ["session_key", "date", "driver_number"], "left"
    )


def _grid_to_intervals(spark: SparkSession, records: DataFrame, view: str) -> None:
    """Register `view`: each grid time `t` with the record interval [t0, t1) holding it.

    This is the only range join. It runs once per session on the shared record
    times, not once per car.
    """
    records.select("session_key", "date").distinct().createOrReplaceTempView("_times")
    spark.sql(
        """SELECT session_key, date AS t0,
               LEAD(date) OVER (PARTITION BY session_key ORDER BY date) AS t1
           FROM _times"""
    ).createOrReplaceTempView("_intervals")
    spark.sql(
        f"""SELECT i.session_key, g.t, i.t0, i.t1
            FROM grid g JOIN _intervals i
              ON g.t >= i.t0 AND g.t < i.t1
             AND unix_micros(i.t1) - unix_micros(i.t0) <= {MAX_GAP_MICROS}"""
    ).createOrReplaceTempView(view)


def telemetry_for_session(spark: SparkSession, bronze: Path, key: int) -> DataFrame:
    """Speed, gear and position of every car on a 0.25 s grid, for one session."""
    sessions = sessions_table(spark, bronze).filter(F.col("session_key") == key)
    car = within_window(
        read_json(spark, CAR_SCHEMA, f"{bronze}/car_data/session_{key}/driver_*.json"),
        sessions,
        "date",
    ).cache()
    loc = within_window(
        read_json(
            spark, LOCATION_SCHEMA, f"{bronze}/location/session_{key}/driver_*.json"
        ),
        sessions,
        "date",
    ).cache()
    if car.isEmpty() or loc.isEmpty():
        raise ValueError(f"session {key}: no car_data or location rows in the window")

    span = car.agg(
        F.min(F.unix_micros("date")).alias("lo"),
        F.max(F.unix_micros("date")).alias("hi"),
    ).first()
    lo = span.lo // GRID_MICROS * GRID_MICROS
    cells = (span.hi - lo) // GRID_MICROS + 1
    spark.range(cells).select(
        F.timestamp_micros(F.lit(lo) + F.col("id") * GRID_MICROS).alias("t")
    ).createOrReplaceTempView("grid")

    ratio = "(unix_micros(m.t) - unix_micros(m.t0)) / (unix_micros(m.t1) - unix_micros(m.t0))"
    lead = "LEAD({c}) OVER (PARTITION BY session_key, driver_number ORDER BY date)"

    _grid_to_intervals(spark, car, "car_map")
    _with_missing_rows(car).createOrReplaceTempView("car_all")
    spark.sql(
        f"""SELECT session_key, driver_number, date AS t0, speed AS speed0,
                {lead.format(c="speed")} AS speed1, n_gear
            FROM car_all"""
    ).createOrReplaceTempView("car_iv")
    car_grid = spark.sql(
        f"""SELECT c.session_key, c.driver_number, m.t,
                c.speed0 + (c.speed1 - c.speed0) * {ratio} AS speed, c.n_gear
            FROM car_map m JOIN car_iv c
              ON m.session_key = c.session_key AND m.t0 = c.t0"""
    )

    _grid_to_intervals(spark, loc, "loc_map")
    _with_missing_rows(loc).createOrReplaceTempView("loc_all")
    # (0, 0, 0) means "no position", not a place on the track.
    spark.sql(
        """SELECT session_key, driver_number, date,
               CASE WHEN x = 0 AND y = 0 AND z = 0 THEN NULL ELSE x END AS x,
               CASE WHEN x = 0 AND y = 0 AND z = 0 THEN NULL ELSE y END AS y
           FROM loc_all"""
    ).createOrReplaceTempView("loc_clean")
    spark.sql(
        f"""SELECT session_key, driver_number, date AS t0,
                x AS x0, {lead.format(c="x")} AS x1,
                y AS y0, {lead.format(c="y")} AS y1
            FROM loc_clean"""
    ).createOrReplaceTempView("loc_iv")
    loc_grid = spark.sql(
        f"""SELECT c.session_key, c.driver_number, m.t,
                c.x0 + (c.x1 - c.x0) * {ratio} AS x,
                c.y0 + (c.y1 - c.y0) * {ratio} AS y
            FROM loc_map m JOIN loc_iv c
              ON m.session_key = c.session_key AND m.t0 = c.t0"""
    )

    # Full join: a cell with only speed or only position is kept, the other side NULL.
    return car_grid.join(
        loc_grid, ["session_key", "driver_number", "t"], "full"
    ).select("session_key", "driver_number", "t", "speed", "n_gear", "x", "y")


def build_small_table(
    spark: SparkSession, name: str, bronze: Path, silver: Path
) -> int:
    out = f"{silver}/{name}"
    SMALL_TABLES[name](spark, bronze).coalesce(1).write.mode("overwrite").parquet(out)
    return spark.read.parquet(out).count()


def build_telemetry(
    spark: SparkSession, bronze: Path, silver: Path, keys: list[int], force: bool
) -> list[int]:
    """Write one partition per session. Returns the keys that failed.

    A session that fails does not stop the rest, and a session already saved is
    skipped unless `force`, so the same command can be run again after a stop.
    """
    out = f"{silver}/telemetry"
    failed = []
    for i, key in enumerate(keys, 1):
        if os.path.isdir(f"{out}/session_key={key}") and not force:
            print(f"[{i}/{len(keys)}] {key}: already saved, skipped", flush=True)
            continue
        started = time.monotonic()
        try:
            (
                telemetry_for_session(spark, bronze, key)
                .write.mode("overwrite")
                .partitionBy("session_key")
                .parquet(out)
            )
            rows = spark.read.parquet(f"{out}/session_key={key}").count()
            note = f"{rows} rows"
        except Exception as error:  # noqa: BLE001 - one bad session must not stop the run
            failed.append(key)
            note = f"FAILED {type(error).__name__}: {str(error)[:200]}"
        finally:
            spark.catalog.clearCache()
        elapsed = time.monotonic() - started
        print(f"[{i}/{len(keys)}] {key}: {note} in {elapsed:.0f}s", flush=True)
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build silver tables from bronze.")
    parser.add_argument("table", choices=[*SMALL_TABLES, "telemetry"])
    parser.add_argument("--bronze-root", type=Path, default=DEFAULT_BRONZE_ROOT)
    parser.add_argument("--silver-root", type=Path, default=DEFAULT_SILVER_ROOT)
    parser.add_argument(
        "--session",
        type=int,
        action="append",
        help="telemetry only: a session key to build (repeatable). "
        "Default: every non-practice session in bronze.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="telemetry only: rebuild sessions that are already saved",
    )
    args = parser.parse_args(argv)

    spark = spark_session(f"f1-silver {args.table}")
    try:
        if args.table != "telemetry":
            rows = build_small_table(
                spark, args.table, args.bronze_root, args.silver_root
            )
            print(f"{args.table}: {rows} rows")
            return
        keys = args.session or telemetry_session_keys(
            [
                session
                for path in sorted(
                    (args.bronze_root / "sessions").glob("session_*.json")
                )
                for session in json.loads(path.read_text())
            ]
        )
        failed = build_telemetry(
            spark, args.bronze_root, args.silver_root, keys, args.force
        )
    finally:
        spark.stop()
    print(f"telemetry: {len(keys) - len(failed)} of {len(keys)} sessions ok")
    if failed:
        raise SystemExit(f"failed sessions: {failed}")
