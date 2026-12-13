"""Timing behind the README's join comparison: where the range join sits when telemetry is put on the 0.25 s grid.

  new: the module as it is. Grid cells are matched to the session's shared record
       times once (one range join), then each car is attached by an equal join.
  old: the way notebook 03 did it for one car, widened to the whole session: the
       grid is range-joined straight onto every car's own intervals. Written for
       this comparison; the project never built a whole session this way.

Both start from the same rows (`_with_missing_rows`) and write the same table, into
OUT_DIR and nowhere else. WARMUP_KEY is built first and not counted, so the timed
session does not pay for starting Spark.

    uv run python benchmarks/join_compare.py new|old WARMUP_KEY KEY OUT_DIR
    uv run python benchmarks/join_compare.py old 11432 11436 /tmp/join-compare
"""

import sys
import time
from pathlib import Path

from pyspark.sql import functions as F

from f1_dashboard import silver as S
from f1_dashboard.collect import DEFAULT_BRONZE_ROOT


def old_way(spark, bronze, key):
    sessions = S.sessions_table(spark, bronze).filter(F.col("session_key") == key)
    car = S.within_window(
        S.read_json(
            spark, S.CAR_SCHEMA, f"{bronze}/car_data/session_{key}/driver_*.json"
        ),
        sessions,
        "date",
    ).cache()
    loc = S.within_window(
        S.read_json(
            spark, S.LOCATION_SCHEMA, f"{bronze}/location/session_{key}/driver_*.json"
        ),
        sessions,
        "date",
    ).cache()
    span = car.agg(
        F.min(F.unix_micros("date")).alias("lo"),
        F.max(F.unix_micros("date")).alias("hi"),
    ).first()
    lo = span.lo // S.GRID_MICROS * S.GRID_MICROS
    cells = (span.hi - lo) // S.GRID_MICROS + 1
    spark.range(cells).select(
        F.timestamp_micros(F.lit(lo) + F.col("id") * S.GRID_MICROS).alias("t")
    ).createOrReplaceTempView("grid")

    ratio = "(unix_micros(g.t) - unix_micros(c.t0)) / (unix_micros(c.t1) - unix_micros(c.t0))"
    lead = "LEAD({c}) OVER (PARTITION BY session_key, driver_number ORDER BY date)"
    on = f"""g.t >= c.t0 AND g.t < c.t1
             AND unix_micros(c.t1) - unix_micros(c.t0) <= {S.MAX_GAP_MICROS}"""

    S._with_missing_rows(car).createOrReplaceTempView("car_all")
    spark.sql(
        f"""SELECT session_key, driver_number, date AS t0, {lead.format(c="date")} AS t1,
                speed AS speed0, {lead.format(c="speed")} AS speed1, n_gear
            FROM car_all"""
    ).createOrReplaceTempView("car_iv")
    car_grid = spark.sql(
        f"""SELECT c.session_key, c.driver_number, g.t,
                c.speed0 + (c.speed1 - c.speed0) * {ratio} AS speed, c.n_gear
            FROM grid g JOIN car_iv c ON {on}"""
    )

    S._with_missing_rows(loc).createOrReplaceTempView("loc_all")
    spark.sql(
        """SELECT session_key, driver_number, date,
               CASE WHEN x = 0 AND y = 0 AND z = 0 THEN NULL ELSE x END AS x,
               CASE WHEN x = 0 AND y = 0 AND z = 0 THEN NULL ELSE y END AS y
           FROM loc_all"""
    ).createOrReplaceTempView("loc_clean")
    spark.sql(
        f"""SELECT session_key, driver_number, date AS t0, {lead.format(c="date")} AS t1,
                x AS x0, {lead.format(c="x")} AS x1, y AS y0, {lead.format(c="y")} AS y1
            FROM loc_clean"""
    ).createOrReplaceTempView("loc_iv")
    loc_grid = spark.sql(
        f"""SELECT c.session_key, c.driver_number, g.t,
                c.x0 + (c.x1 - c.x0) * {ratio} AS x,
                c.y0 + (c.y1 - c.y0) * {ratio} AS y
            FROM grid g JOIN loc_iv c ON {on}"""
    )
    return car_grid.join(
        loc_grid, ["session_key", "driver_number", "t"], "full"
    ).select("session_key", "driver_number", "t", "speed", "n_gear", "x", "y")


def main():
    mode, warmup, key, out = (
        sys.argv[1],
        int(sys.argv[2]),
        int(sys.argv[3]),
        sys.argv[4],
    )
    build = S.telemetry_for_session if mode == "new" else old_way
    bronze = Path(DEFAULT_BRONZE_ROOT)
    spark = S.spark_session(f"join-compare-{mode}")
    for label, k in (("warmup", warmup), ("timed", key)):
        started = time.monotonic()
        build(spark, bronze, k).write.mode("overwrite").partitionBy(
            "session_key"
        ).parquet(f"{out}/{mode}")
        elapsed = time.monotonic() - started
        table = spark.read.parquet(f"{out}/{mode}/session_key={k}")
        nulls = table.filter("speed IS NULL OR x IS NULL").count()
        print(
            f"{mode} {label} {k}: {table.count()} rows, {nulls} with a NULL, {elapsed:.1f}s",
            flush=True,
        )
        spark.catalog.clearCache()
    spark.stop()


main()
