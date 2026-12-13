"""Build gold parquet tables from silver with PySpark. Gold is what the dashboard reads.

Tables this module writes (rules decided 2026-12-12), in the order they depend on
each other:
    sessions        one row per non-practice session: real start and end, whether
                    the start was rolling, whether there is position data to draw
    replay          one row per session, car and 0.25 s from 10 s before the real
                    start to the end, with the car's position and the direction
                    it is heading; partitioned by session_key
    race_control    one row per message of a non-practice session, with the seconds
                    since the real start
    lap_positions   one row per race or sprint, car and lap: position when the lap
                    ended. Lap 0 is the grid. This is the order on track; the
                    official result is silver session_result
    season_points   one row per season, driver and race or sprint, with the running
                    total. Rounds a driver missed are rows with 0 points
    season_summary  one row per season and driver: final standing and the counts
                    the summary cards show (wins, podiums, poles, ...)
    fastest_laps    each driver's fastest lap as speed against distance;
                    partitioned by session_key
    lap_segments    that lap cut into SEGMENTS equal parts of its distance, with
                    the seconds spent in each
    track_outline   the line of the track for each session: the coordinates of one
                    fastest lap, in order

`replay`, `race_control` and `lap_positions` read gold `sessions`; `track_outline`
reads gold `fastest_laps`; `season_summary` reads gold
`season_points`; `lap_segments` reads gold `fastest_laps`.
"""

from __future__ import annotations

import argparse
import os
import time
from pathlib import Path

from pyspark.sql import DataFrame, SparkSession

from f1_dashboard.silver import DEFAULT_SILVER_ROOT, spark_session

DEFAULT_GOLD_ROOT = Path.home() / "f1-data" / "gold"

# The replay is stored from this long before the real start; the screen shows less.
REPLAY_LEAD = "INTERVAL 10 SECONDS"
# A start is rolling when more than half the cars are moving this long before it.
ROLLING_CHECK = "INTERVAL 3 SECONDS"
# A session has position data when at least this share of its cells between start
# and end has coordinates. Below it the screen shows a notice instead of the dots.
MIN_LOCATION_SHARE = 0.5
RACE_POINTS = (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)
SPRINT_POINTS = (8, 7, 6, 5, 4, 3, 2, 1)
# The point for the fastest lap was given until this season.
LAST_FASTEST_LAP_POINT_YEAR = 2024
SEGMENTS = 25
# A fastest lap is left out when its distance differs from the session's median lap
# by more than this share: it was not a full lap, or its speed record is broken.
LAP_DISTANCE_TOLERANCE = 0.05
GRID_SECONDS = 0.25
# Heading is the direction from the cell this many cells back to the cell this many
# ahead (1 s in all), which evens out the uneven coordinate timestamps. A car that
# moved less than HEADING_MIN_MOVE (coordinate units, 1/10 m) in that time keeps
# its last heading, or before it first moves (on the grid) the heading it
# sets off with: a parked car has no direction of its own.
HEADING_SPAN = 2
HEADING_MIN_MOVE = 20

POSITION_AT = (
    "p.session_key = {a}.session_key AND p.driver_number = {a}.driver_number "
    "AND {a}.t >= p.valid_from AND (p.valid_to IS NULL OR {a}.t < p.valid_to)"
)


def rule_points(
    session_name: str, year: int, position: int | None, fastest_lap: bool
) -> float:
    """Points a finishing position earns.

    Source points are missing for some rows (2023 Jeddah and Austin), so points are
    computed from the official position instead of copied. On every other race and
    sprint from 2023 to 2026 this gives exactly the source's points.
    """
    table = SPRINT_POINTS if session_name == "Sprint" else RACE_POINTS
    if position is None or not 1 <= position <= len(table):
        return 0.0
    bonus = (
        session_name != "Sprint" and fastest_lap and year <= LAST_FASTEST_LAP_POINT_YEAR
    )
    return float(table[position - 1] + bonus)


def _views(spark: SparkSession, root: Path, names: dict[str, str]) -> None:
    for view, table in names.items():
        spark.read.parquet(f"{root}/{table}").createOrReplaceTempView(view)


def sessions_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(
        spark,
        silver,
        {
            "sessions": "sessions",
            "race_control": "race_control",
            "telemetry": "telemetry",
        },
    )
    return spark.sql(f"""
        WITH times AS (
          SELECT session_key,
                 coalesce(min(CASE WHEN message = 'SESSION STARTED' THEN date END),
                          min(CASE WHEN message = 'RACE START' THEN date END)) AS start_time,
                 max(CASE WHEN message = 'SESSION FINISHED' THEN date END) AS end_time
          FROM race_control GROUP BY session_key
        ), base AS (
          SELECT s.session_key, s.session_type, t.start_time, t.end_time
          FROM sessions s JOIN times t USING (session_key)
          WHERE s.session_name NOT LIKE 'Practice%'
        ), moving AS (
          SELECT b.session_key, count(*) AS cars,
                 sum(CASE WHEN tel.speed > 0 THEN 1 ELSE 0 END) AS moving
          FROM base b JOIN telemetry tel
            ON tel.session_key = b.session_key
           AND tel.t = date_trunc('second', b.start_time) - {ROLLING_CHECK}
          GROUP BY b.session_key
        ), located AS (
          SELECT b.session_key,
                 avg(CASE WHEN tel.x IS NOT NULL THEN 1.0 ELSE 0.0 END) AS share
          FROM base b JOIN telemetry tel
            ON tel.session_key = b.session_key
           AND tel.t >= b.start_time AND tel.t <= b.end_time
          GROUP BY b.session_key
        )
        SELECT b.session_key, b.start_time, b.end_time,
               -- only races and sprints have a start to speak of
               CASE WHEN b.session_type = 'Race'
                    THEN coalesce(m.moving > m.cars / 2, false) END AS is_rolling_start,
               coalesce(l.share >= {MIN_LOCATION_SHARE}, false) AS has_location
        FROM base b LEFT JOIN moving m USING (session_key)
                    LEFT JOIN located l USING (session_key)
        ORDER BY session_key
    """)


def replay_for_session(spark: SparkSession, key: int) -> DataFrame:
    """Needs the views `telemetry`, `position` and `gs` (gold sessions).

    `heading` is in degrees, counter-clockwise from the +x axis of the coordinates.
    """
    return (
        spark.sql(f"""
            WITH cells AS (
              SELECT t.session_key, t.t, t.driver_number, t.x, t.y, t.speed, p.position
              FROM telemetry t
              JOIN gs ON gs.session_key = t.session_key
              LEFT JOIN position p ON {POSITION_AT.format(a="t")}
              WHERE t.session_key = {key}
                AND t.t >= gs.start_time - {REPLAY_LEAD} AND t.t <= gs.end_time
            ), moved AS (
              SELECT *,
                     lead(x, {HEADING_SPAN}) OVER w - lag(x, {HEADING_SPAN}) OVER w AS dx,
                     lead(y, {HEADING_SPAN}) OVER w - lag(y, {HEADING_SPAN}) OVER w AS dy
              FROM cells WINDOW w AS (PARTITION BY driver_number ORDER BY t)
            )
            SELECT session_key, t, driver_number, x, y, speed, position,
                   coalesce(
                     last(h, true) OVER (PARTITION BY driver_number ORDER BY t
                       ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW),
                     min_by(h, CASE WHEN h IS NOT NULL THEN t END) OVER (
                       PARTITION BY driver_number)) AS heading
            FROM (SELECT *, CASE WHEN dx * dx + dy * dy >= {HEADING_MIN_MOVE**2}
                                 THEN degrees(atan2(dy, dx)) END AS h
                  FROM moved)
        """)
        .coalesce(1)
        .sortWithinPartitions("t", "driver_number")
    )


def race_control_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(spark, silver, {"race_control": "race_control"})
    _views(spark, gold, {"gs": "sessions"})
    return spark.sql("""
        SELECT rc.session_key, rc.date,
               (unix_micros(rc.date) - unix_micros(gs.start_time)) / 1e6 AS session_seconds,
               rc.lap_number, rc.category, rc.flag, rc.scope, rc.sector,
               rc.qualifying_phase, rc.driver_number, rc.message
        FROM race_control rc JOIN gs USING (session_key)
        ORDER BY session_key, date
    """)


def lap_positions_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(
        spark,
        silver,
        {"sessions": "sessions", "position": "position", "laps": "laps"},
    )
    _views(spark, gold, {"gs": "sessions"})
    # A lap ends when the same car's next lap starts; the last lap ends after its
    # duration. A last lap without a duration was not finished and gets no row.
    return spark.sql(f"""
        WITH race AS (SELECT session_key FROM sessions WHERE session_type = 'Race'),
        moments AS (
          SELECT l.session_key, l.driver_number, l.lap_number,
                 coalesce(lead(l.date_start) OVER (PARTITION BY l.session_key, l.driver_number
                                                   ORDER BY l.lap_number),
                          l.date_start + make_dt_interval(0, 0, 0, l.lap_duration)) AS t
          FROM laps l JOIN race USING (session_key)
          UNION ALL
          SELECT p.session_key, p.driver_number, 0 AS lap_number, gs.start_time AS t
          FROM (SELECT DISTINCT session_key, driver_number FROM position) p
          JOIN race USING (session_key) JOIN gs USING (session_key)
        )
        SELECT m.session_key, m.driver_number, m.lap_number, m.t, p.position
        FROM moments m JOIN position p ON {POSITION_AT.format(a="m")}
        WHERE m.t IS NOT NULL
        ORDER BY session_key, lap_number, position
    """)


def season_points_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(
        spark,
        silver,
        {
            "sessions": "sessions",
            "session_result": "session_result",
            "laps": "laps",
            "drivers": "drivers",
        },
    )
    spark.udf.register("rule_points", rule_points, "double")
    return spark.sql("""
        WITH ev AS (
          SELECT session_key, year, location, session_name,
                 row_number() OVER (PARTITION BY year ORDER BY date_start) AS event_order
          FROM sessions WHERE session_type = 'Race'
        ), fl AS (
          SELECT session_key, driver_number FROM (
            SELECT session_key, driver_number,
                   row_number() OVER (PARTITION BY session_key ORDER BY lap_duration) rn
            FROM laps WHERE lap_duration IS NOT NULL) WHERE rn = 1
        ), res AS (
          SELECT ev.year, r.session_key, r.driver_number, r.position,
                 coalesce(r.points, 0) AS source_points,
                 rule_points(ev.session_name, ev.year, r.position,
                             fl.driver_number IS NOT NULL) AS rule_points
          FROM session_result r JOIN ev USING (session_key)
          LEFT JOIN fl ON fl.session_key = r.session_key
                      AND fl.driver_number = r.driver_number
        ), frame AS (
          -- every driver of the season x every event of the season, so a driver
          -- who missed a round still has a row there
          SELECT d.year, d.driver_number, ev.session_key, ev.event_order,
                 ev.location, ev.session_name
          FROM (SELECT DISTINCT year, driver_number FROM res) d JOIN ev USING (year)
        )
        SELECT f.year, f.event_order, f.session_key, f.location, f.session_name,
               f.driver_number,
               coalesce(last(dr.name_acronym, true) OVER w,
                        first(dr.name_acronym, true) OVER later) AS name_acronym,
               coalesce(last(dr.team_name, true) OVER w,
                        first(dr.team_name, true) OVER later) AS team_name,
               coalesce(last(dr.team_colour, true) OVER w,
                        first(dr.team_colour, true) OVER later) AS team_colour,
               res.position,
               coalesce(res.rule_points, 0) AS points,
               coalesce(res.rule_points != res.source_points, false) AS points_rebuilt,
               sum(coalesce(res.rule_points, 0)) OVER w AS total_points
        FROM frame f
        LEFT JOIN res ON res.session_key = f.session_key
                     AND res.driver_number = f.driver_number
        LEFT JOIN drivers dr ON dr.session_key = f.session_key
                            AND dr.driver_number = f.driver_number
        WINDOW w AS (PARTITION BY f.year, f.driver_number ORDER BY f.event_order
                     ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW),
               later AS (PARTITION BY f.year, f.driver_number ORDER BY f.event_order
                         ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING)
        ORDER BY year, event_order, total_points DESC
    """)


def season_summary_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(
        spark,
        silver,
        {"sessions": "sessions", "session_result": "session_result", "laps": "laps"},
    )
    _views(spark, gold, {"sp": "season_points"})
    # Counts use the official result. A pole is first place in Qualifying, before
    # any grid penalty. Standing ties go to the driver with more wins.
    return spark.sql("""
        WITH r AS (
          SELECT s.year, s.session_name, sr.*
          FROM session_result sr JOIN sessions s USING (session_key)
          WHERE s.session_name IN ('Race', 'Sprint', 'Qualifying')
        ), counts AS (
          SELECT year, driver_number,
                 sum(int(session_name = 'Race' AND NOT coalesce(dns, false))) AS races,
                 sum(int(session_name = 'Race' AND position = 1)) AS wins,
                 sum(int(session_name = 'Race' AND position <= 3)) AS podiums,
                 sum(int(session_name = 'Sprint' AND position = 1)) AS sprint_wins,
                 sum(int(session_name = 'Qualifying' AND position = 1)) AS poles,
                 sum(int(session_name = 'Race' AND coalesce(dnf, false))) AS dnfs,
                 min(CASE WHEN session_name = 'Race' THEN position END) AS best_finish
          FROM r GROUP BY year, driver_number
        ), fastest AS (
          SELECT year, driver_number, count(*) AS fastest_laps FROM (
            SELECT s.year, l.driver_number,
                   row_number() OVER (PARTITION BY l.session_key ORDER BY l.lap_duration) rn
            FROM laps l JOIN sessions s USING (session_key)
            WHERE s.session_name = 'Race' AND l.lap_duration IS NOT NULL) WHERE rn = 1
          GROUP BY year, driver_number
        ), final AS (
          SELECT year, driver_number, name_acronym, team_name, team_colour, total_points
          FROM sp WHERE (year, event_order) IN (SELECT year, max(event_order) FROM sp GROUP BY year)
        )
        SELECT f.year,
               row_number() OVER (PARTITION BY f.year ORDER BY f.total_points DESC,
                                  coalesce(c.wins, 0) DESC, f.driver_number) AS standing,
               f.driver_number, f.name_acronym, f.team_name, f.team_colour,
               f.total_points AS points,
               int(coalesce(c.races, 0)) AS races, int(coalesce(c.wins, 0)) AS wins,
               int(coalesce(c.podiums, 0)) AS podiums, int(coalesce(c.poles, 0)) AS poles,
               int(coalesce(c.sprint_wins, 0)) AS sprint_wins,
               int(coalesce(q.fastest_laps, 0)) AS fastest_laps,
               int(coalesce(c.dnfs, 0)) AS dnfs, c.best_finish
        FROM final f LEFT JOIN counts c USING (year, driver_number)
                     LEFT JOIN fastest q USING (year, driver_number)
        ORDER BY year, standing
    """)


def fastest_laps_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(
        spark,
        silver,
        {"sessions": "sessions", "laps": "laps", "telemetry": "telemetry"},
    )
    spark.sql("""
        CREATE OR REPLACE TEMP VIEW best AS
        SELECT session_key, driver_number, lap_number, date_start, lap_duration FROM (
          SELECT l.*, row_number() OVER (PARTITION BY l.session_key, l.driver_number
                                         ORDER BY l.lap_duration, l.lap_number) rn
          FROM laps l JOIN sessions s USING (session_key)
          WHERE s.session_name NOT LIKE 'Practice%'
            AND l.lap_duration IS NOT NULL AND l.date_start IS NOT NULL) WHERE rn = 1
    """)
    spark.sql("""
        CREATE OR REPLACE TEMP VIEW cells AS
        SELECT b.session_key, b.driver_number, b.lap_number, b.lap_duration,
               t.t, t.speed, t.x, t.y,
               (unix_micros(t.t) - unix_micros(b.date_start)) / 1e6 AS lap_seconds
        FROM best b JOIN telemetry t
          ON t.session_key = b.session_key AND t.driver_number = b.driver_number
         AND t.t >= b.date_start
         AND t.t < b.date_start + make_dt_interval(0, 0, 0, b.lap_duration)
    """)
    # Distance comes from speed, not from coordinates: coordinate timestamps are
    # uneven, and the error would add up along the lap.
    spark.sql(f"""
        CREATE OR REPLACE TEMP VIEW lapsum AS
        SELECT session_key, driver_number, lap_duration, count(*) cells,
               sum(int(speed IS NULL)) no_speed,
               sum(speed / 3.6 * {GRID_SECONDS}) dist
        FROM cells GROUP BY session_key, driver_number, lap_duration
    """)
    spark.sql(f"""
        CREATE OR REPLACE TEMP VIEW usable AS
        SELECT l.session_key, l.driver_number
        FROM lapsum l JOIN (SELECT session_key, percentile_approx(dist, 0.5) med
                            FROM lapsum WHERE no_speed = 0 GROUP BY session_key) m
          USING (session_key)
        WHERE l.no_speed = 0
          AND abs(l.cells - l.lap_duration / {GRID_SECONDS}) <= 2
          AND abs(l.dist / m.med - 1) <= {LAP_DISTANCE_TOLERANCE}
    """)
    spark.sql(f"""
        CREATE OR REPLACE TEMP VIEW dist AS
        SELECT c.*,
               first(c.speed) OVER whole / 3.6 * first(c.lap_seconds) OVER whole
               + coalesce(sum(c.speed / 3.6 * {GRID_SECONDS}) OVER (
                   PARTITION BY c.session_key, c.driver_number ORDER BY c.t
                   ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS distance_m
        FROM cells c JOIN usable u USING (session_key, driver_number)
        WINDOW whole AS (PARTITION BY c.session_key, c.driver_number ORDER BY c.t
                         ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
    """)
    return (
        spark.sql("""
            SELECT session_key, driver_number, lap_number, lap_duration, t, lap_seconds,
                   distance_m,
                   distance_m / (last(distance_m) OVER w + last(speed) OVER w / 3.6
                                 * (lap_duration - last(lap_seconds) OVER w)) AS lap_fraction,
                   speed, x, y
            FROM dist
            WINDOW w AS (PARTITION BY session_key, driver_number ORDER BY t
                         ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
        """)
        .repartition("session_key")
        .sortWithinPartitions("driver_number", "t")
    )


def lap_segments_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(spark, gold, {"fl": "fastest_laps"})
    # The moment a lap reaches k/SEGMENTS of its distance lies on the straight line
    # between the two cells around it.
    return spark.sql(f"""
        WITH pts AS (
          SELECT session_key, driver_number, lap_duration,
                 lap_fraction f0, lap_seconds s0,
                 coalesce(lead(lap_fraction) OVER w, 1.0) f1,
                 coalesce(lead(lap_seconds) OVER w, lap_duration) s1
          FROM fl WINDOW w AS (PARTITION BY session_key, driver_number ORDER BY t)
        ), cross_at AS (
          SELECT p.session_key, p.driver_number, k.k,
                 p.s0 + (k.k / {SEGMENTS}.0 - p.f0) / (p.f1 - p.f0) * (p.s1 - p.s0) AS at_seconds
          FROM pts p JOIN (SELECT explode(sequence(1, {SEGMENTS} - 1)) k) k
            ON p.f0 <= k.k / {SEGMENTS}.0 AND k.k / {SEGMENTS}.0 < p.f1
          UNION ALL
          SELECT DISTINCT session_key, driver_number, {SEGMENTS}, lap_duration FROM pts
        )
        SELECT session_key, driver_number, k AS segment,
               at_seconds - coalesce(lag(at_seconds) OVER (
                 PARTITION BY session_key, driver_number ORDER BY k), 0) AS seconds
        FROM cross_at ORDER BY session_key, driver_number, segment
    """)


def track_outline_table(spark: SparkSession, silver: Path, gold: Path) -> DataFrame:
    _views(spark, gold, {"fl": "fastest_laps"})
    # The quickest of the session's fastest laps that has coordinates in every cell.
    return spark.sql("""
        WITH whole AS (
          SELECT session_key, driver_number, lap_duration FROM fl
          GROUP BY session_key, driver_number, lap_duration
          HAVING sum(int(x IS NULL)) = 0
        ), pick AS (
          SELECT session_key, driver_number FROM (
            SELECT *, row_number() OVER (PARTITION BY session_key
                                         ORDER BY lap_duration, driver_number) rn
            FROM whole) WHERE rn = 1
        )
        SELECT f.session_key,
               row_number() OVER (PARTITION BY f.session_key ORDER BY f.t) AS point,
               f.lap_fraction, f.x, f.y
        FROM fl f JOIN pick USING (session_key, driver_number)
        ORDER BY session_key, point
    """)


# name -> (builder, partitioned by session_key)
WHOLE_TABLES = {
    "sessions": (sessions_table, False),
    "race_control": (race_control_table, False),
    "lap_positions": (lap_positions_table, False),
    "season_points": (season_points_table, False),
    "season_summary": (season_summary_table, False),
    "fastest_laps": (fastest_laps_table, True),
    "lap_segments": (lap_segments_table, False),
    "track_outline": (track_outline_table, False),
}
ORDER = [
    "sessions",
    "replay",
    "race_control",
    "lap_positions",
    "season_points",
    "season_summary",
    "fastest_laps",
    "lap_segments",
    "track_outline",
]


def build_whole_table(spark: SparkSession, name: str, silver: Path, gold: Path) -> int:
    builder, partitioned = WHOLE_TABLES[name]
    out = f"{gold}/{name}"
    table = builder(spark, silver, gold)
    if partitioned:
        # static: a session that no longer has rows must not keep its old folder
        (
            table.write.mode("overwrite")
            .option("partitionOverwriteMode", "static")
            .partitionBy("session_key")
            .parquet(out)
        )
    else:
        table.coalesce(1).write.mode("overwrite").parquet(out)
    return spark.read.parquet(out).count()


def build_replay(
    spark: SparkSession, silver: Path, gold: Path, keys: list[int] | None, force: bool
) -> list[int]:
    """Write one partition per session. Returns the keys that failed.

    Like silver telemetry: a failure does not stop the rest, and a session already
    saved is skipped unless `force`.
    """
    _views(spark, silver, {"telemetry": "telemetry", "position": "position"})
    _views(spark, gold, {"gs": "sessions"})
    spark.table("position").cache()
    if keys is None:
        keys = [
            row[0]
            for row in spark.sql(
                "SELECT session_key FROM gs ORDER BY session_key"
            ).collect()
        ]
    out = f"{gold}/replay"
    failed = []
    for i, key in enumerate(keys, 1):
        if os.path.isdir(f"{out}/session_key={key}") and not force:
            print(f"[{i}/{len(keys)}] {key}: already saved, skipped", flush=True)
            continue
        started = time.monotonic()
        try:
            (
                replay_for_session(spark, key)
                .write.mode("overwrite")
                .partitionBy("session_key")
                .parquet(out)
            )
            rows = spark.read.parquet(f"{out}/session_key={key}").count()
            note = f"{rows} rows"
        except Exception as error:  # noqa: BLE001 - one bad session must not stop the run
            failed.append(key)
            note = f"FAILED {type(error).__name__}: {str(error)[:200]}"
        elapsed = time.monotonic() - started
        print(f"[{i}/{len(keys)}] {key}: {note} in {elapsed:.0f}s", flush=True)
    print(f"replay: {len(keys) - len(failed)} of {len(keys)} sessions ok")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build gold tables from silver.")
    parser.add_argument("table", choices=[*ORDER, "all"])
    parser.add_argument("--silver-root", type=Path, default=DEFAULT_SILVER_ROOT)
    parser.add_argument("--gold-root", type=Path, default=DEFAULT_GOLD_ROOT)
    parser.add_argument(
        "--session",
        type=int,
        action="append",
        help="replay only: a session key to build (repeatable). "
        "Default: every session in gold sessions.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="replay only: rebuild sessions that are already saved",
    )
    args = parser.parse_args(argv)

    failed: list[int] = []
    spark = spark_session(f"f1-gold {args.table}")
    try:
        for name in ORDER if args.table == "all" else [args.table]:
            if name == "replay":
                failed = build_replay(
                    spark, args.silver_root, args.gold_root, args.session, args.force
                )
            else:
                rows = build_whole_table(spark, name, args.silver_root, args.gold_root)
                print(f"{name}: {rows} rows", flush=True)
    finally:
        spark.stop()
    if failed:
        raise SystemExit(f"failed sessions: {failed}")
