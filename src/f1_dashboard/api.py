"""HTTP API the dashboard reads: gold parquet (and two silver tables for names) through DuckDB.

    f1-api [--host 127.0.0.1] [--port 8200] [--web web/dist]

The data folder is F1_DATA (default ~/f1-data), holding gold/ and silver/. Every answer is
JSON. With --web the built dashboard is answered from the same address, so one process is the whole
site. Coordinates are OpenF1's (1 unit = 0.1 m), times are seconds from the session's real
start unless a field says otherwise.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import duckdb
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response

STEP = 0.25  # seconds between replay rows, as gold writes them

app = FastAPI(title="f1-dashboard")
app.add_middleware(GZipMiddleware, minimum_size=1000)


def data_root() -> Path:
    return Path(os.environ.get("F1_DATA", Path.home() / "f1-data"))


def table(layer: str, name: str, session_key: int | None = None) -> str:
    """A FROM expression for one table. With session_key, only that session's partition is opened."""
    folder = data_root() / layer / name
    part = folder / f"session_key={session_key}"
    if session_key is not None and part.is_dir():
        files = (part / "*.parquet").as_posix()
        return f"(SELECT *, {int(session_key)} AS session_key FROM read_parquet('{files}'))"
    files = (folder / "**" / "*.parquet").as_posix()
    return f"read_parquet('{files}', hive_partitioning = true)"


def rows(sql: str, params: list | None = None) -> list[dict]:
    with duckdb.connect() as con:
        con.execute("SET TimeZone = 'UTC'")
        cur = con.execute(sql, params or [])
        names = [c[0] for c in cur.description]
        return [dict(zip(names, r)) for r in cur.fetchall()]


def meetings() -> str:
    """A FROM expression for the race weekends: their name and OpenF1's addresses of a flag and a circuit picture.

    Read from the collected JSON (bronze), because silver has no meetings table yet; nothing when none is collected.
    """
    folder = data_root() / "bronze" / "meetings"
    if not any(folder.glob("*.json")):
        return "(SELECT NULL::INTEGER AS meeting_key, NULL AS meeting_name, NULL AS country_flag, NULL AS circuit_image WHERE false)"
    files = (folder / "*.json").as_posix()
    return f"(SELECT DISTINCT meeting_key, meeting_name, country_flag, circuit_image FROM read_json_auto('{files}', union_by_name = true))"


SESSIONS_SQL = """
    SELECT g.session_key, s.year, s.location, s.country_name, s.circuit_short_name,
           s.session_name, s.session_type, g.start_time, g.end_time,
           g.is_rolling_start, g.has_location,
           g.session_key IN (SELECT session_key FROM {outline}) AS has_outline,
           m.meeting_name, m.country_flag, m.circuit_image
    FROM {gold} g JOIN {silver} s USING (session_key) LEFT JOIN {meetings} m USING (meeting_key)
"""


def sessions_sql() -> str:
    return SESSIONS_SQL.format(
        gold=table("gold", "sessions"),
        silver=table("silver", "sessions"),
        outline=table("gold", "track_outline"),
        meetings=meetings(),
    )


def session(session_key: int) -> dict:
    found = rows(sessions_sql() + " WHERE g.session_key = ?", [session_key])
    if not found:
        raise HTTPException(404, f"no session {session_key} in gold")
    return found[0]


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}


@app.get("/api/sessions")
def list_sessions() -> list[dict]:
    """Every session gold has, newest first."""
    return rows(sessions_sql() + " ORDER BY g.start_time DESC")


@app.get("/api/sessions/{session_key}")
def get_session(session_key: int) -> dict:
    """One session with its drivers (name, team, team colour, how their session ended) and its pit stops."""
    out = session(session_key)
    out["drivers"] = rows(
        f"""SELECT d.driver_number, name_acronym, full_name, team_name, team_colour, headshot_url,
                   CASE WHEN r.dsq THEN 'dsq' WHEN r.dns THEN 'dns' WHEN r.dnf THEN 'dnf' END AS result
            FROM {table("silver", "drivers")} d LEFT JOIN {results()} r USING (session_key, driver_number)
            WHERE d.session_key = ? ORDER BY d.driver_number""",
        [session_key],
    )
    out["pits"] = pits(session_key, out["start_time"])
    return out


def results() -> str:
    """A FROM expression for how each driver's session ended; nothing when the table is not built."""
    if not any((data_root() / "silver" / "session_result").rglob("*.parquet")):
        return "(SELECT NULL::INTEGER AS session_key, NULL::INTEGER AS driver_number, false AS dnf, false AS dns, false AS dsq WHERE false)"
    return table("silver", "session_result")


def pits(session_key: int, start_time) -> list[dict]:
    """When each car was in the pit lane, in seconds from the start.

    Read from the collected JSON (bronze): silver has no pit table. A record's date is the moment the car
    leaves the lane and lane_duration how long it was in it (checked against the positions of one race:
    in all 36 stops the car was off the track for that whole stretch).
    """
    file = data_root() / "bronze" / "pit" / f"session_{int(session_key)}.json"
    if not file.is_file():
        return []
    return rows(
        f"""SELECT driver_number, round(epoch(date::TIMESTAMPTZ - ?::TIMESTAMP) - lane_duration, 2) AS "start",
                   round(epoch(date::TIMESTAMPTZ - ?::TIMESTAMP), 2) AS "end"
            FROM read_json_auto('{file.as_posix()}')
            WHERE lane_duration IS NOT NULL AND driver_number IS NOT NULL ORDER BY 3""",
        [start_time, start_time],
    )


def replay_grid(session_key: int) -> dict:
    """One session's replay as arrays on a common clock: value k of every array is at t0 + k * step."""
    data = rows(
        f"""SELECT driver_number, CAST(round(epoch(t - s.start_time) / {STEP}) AS INTEGER) AS k,
                   x, y, speed, position, heading
            FROM {table("gold", "replay", session_key)} r
            JOIN {table("gold", "sessions")} s ON s.session_key = r.session_key
            WHERE r.session_key = ?""",
        [session_key],
    )
    if not data:
        return {"t0": 0.0, "step": STEP, "steps": 0, "cars": {}}
    first = min(r["k"] for r in data)
    steps = max(r["k"] for r in data) - first + 1
    cars: dict[int, dict[str, list]] = {}
    for r in data:
        car = cars.get(r["driver_number"])
        if car is None:
            car = cars[r["driver_number"]] = {
                f: [None] * steps for f in ("x", "y", "h", "v", "p")
            }
        k = r["k"] - first
        if r["x"] is not None:
            car["x"][k], car["y"][k] = round(r["x"]), round(r["y"])
        if r["heading"] is not None:
            car["h"][k] = round(r["heading"])
        if r["speed"] is not None:
            car["v"][k] = round(r["speed"])
        car["p"][k] = r["position"]
    return {"t0": first * STEP, "step": STEP, "steps": steps, "cars": cars}


@app.get("/api/sessions/{session_key}/replay")
def replay(session_key: int) -> Response:
    """Per car: x, y, h (heading, degrees), v (km/h), p (position), one value per step; null where unknown."""
    session(session_key)
    return Response(replay_packed(session_key), media_type="application/json", headers={"Content-Encoding": "gzip"})


@lru_cache(maxsize=4)
def replay_packed(session_key: int) -> bytes:
    """The replay as it goes out: a race is 9 MB of JSON, and writing and packing it takes a second, so once."""
    return gzip.compress(json.dumps(replay_grid(session_key), separators=(",", ":")).encode(), compresslevel=6)


@app.get("/api/sessions/{session_key}/outline")
def outline(session_key: int) -> list[list[float]]:
    """The circuit as [x, y] points in lap order (one fastest lap). Empty when gold has none."""
    session(session_key)
    found = rows(
        f"SELECT x, y FROM {table('gold', 'track_outline')} WHERE session_key = ? ORDER BY point",
        [session_key],
    )
    return [[r["x"], r["y"]] for r in found]


@app.get("/api/sessions/{session_key}/race-control")
def race_control(session_key: int) -> list[dict]:
    session(session_key)
    return rows(
        f"""SELECT session_seconds, lap_number, category, flag, scope, sector, driver_number, message
            FROM {table("gold", "race_control")} WHERE session_key = ? ORDER BY session_seconds""",
        [session_key],
    )


@app.get("/api/sessions/{session_key}/lap-positions")
def lap_positions(session_key: int) -> list[dict]:
    """Position of each car at the end of each lap (lap 0 is the grid), with the lap's end in session seconds."""
    start = session(session_key)["start_time"]
    return rows(
        f"""SELECT driver_number, lap_number, position, epoch(t - CAST(? AS TIMESTAMP)) AS session_seconds
            FROM {table("gold", "lap_positions")} WHERE session_key = ?
            ORDER BY driver_number, lap_number""",
        [start, session_key],
    )


def driver_list(drivers: str | None) -> list[int]:
    try:
        return [int(d) for d in drivers.split(",")] if drivers else []
    except ValueError as err:
        raise HTTPException(422, "drivers must be numbers separated by commas") from err


@app.get("/api/sessions/{session_key}/fastest-laps")
def fastest_laps(session_key: int, drivers: str | None = Query(None)) -> dict:
    """Each driver's fastest lap: lap_number, lap_duration and points [distance_m, speed, lap_seconds, x, y]."""
    session(session_key)
    wanted = driver_list(drivers)
    only = f"AND driver_number IN ({', '.join('?' * len(wanted))})" if wanted else ""
    found = rows(
        f"""SELECT driver_number, lap_number, lap_duration, distance_m, speed, lap_seconds, x, y
            FROM {table("gold", "fastest_laps", session_key)}
            WHERE session_key = ? {only} ORDER BY driver_number, lap_seconds""",
        [session_key, *wanted],
    )
    out: dict[int, dict] = {}
    for r in found:
        lap = out.setdefault(
            r["driver_number"],
            {
                "lap_number": r["lap_number"],
                "lap_duration": r["lap_duration"],
                "points": [],
            },
        )
        lap["points"].append(
            [r["distance_m"], r["speed"], r["lap_seconds"], r["x"], r["y"]]
        )
    return out


@app.get("/api/sessions/{session_key}/lap-segments")
def lap_segments(session_key: int, drivers: str | None = Query(None)) -> dict:
    """Seconds each driver spent in each equal part of their fastest lap, in segment order."""
    session(session_key)
    wanted = driver_list(drivers)
    only = f"AND driver_number IN ({', '.join('?' * len(wanted))})" if wanted else ""
    found = rows(
        f"""SELECT driver_number, segment, seconds FROM {table("gold", "lap_segments")}
            WHERE session_key = ? {only} ORDER BY driver_number, segment""",
        [session_key, *wanted],
    )
    out: dict[int, list[float]] = {}
    for r in found:
        out.setdefault(r["driver_number"], []).append(r["seconds"])
    return out


@app.get("/api/seasons")
def seasons() -> list[int]:
    found = rows(
        f"SELECT DISTINCT year FROM {table('gold', 'season_summary')} ORDER BY year DESC"
    )
    return [r["year"] for r in found]


def season_names() -> str:
    """Each driver's full name and photo address in a year: silver's latest of that year (takes the year)."""
    return f"""SELECT d.driver_number, max_by(d.full_name, d.session_key) AS full_name,
                      max_by(d.headshot_url, d.session_key) FILTER (WHERE d.headshot_url IS NOT NULL) AS headshot_url
               FROM {table("silver", "drivers")} d JOIN {table("silver", "sessions")} s USING (session_key)
               WHERE s.year = ? GROUP BY d.driver_number"""


@app.get("/api/seasons/{year}/summary")
def season_summary(year: int) -> list[dict]:
    found = rows(
        f"""SELECT g.* EXCLUDE (year), n.full_name, n.headshot_url
            FROM {table("gold", "season_summary")} g LEFT JOIN ({season_names()}) n USING (driver_number)
            WHERE g.year = ? ORDER BY g.standing""",
        [year, year],
    )
    if not found:
        raise HTTPException(404, f"no season {year} in gold")
    return found


@app.get("/api/seasons/{year}/points")
def season_points(year: int) -> list[dict]:
    """One row per driver and race or sprint, in event order, with the running total."""
    found = rows(
        f"""SELECT g.event_order, g.session_key, g.location, g.session_name, g.driver_number, g.name_acronym,
                   n.full_name, g.team_name, g.team_colour, g.position, g.points, g.total_points
            FROM {table("gold", "season_points")} g LEFT JOIN ({season_names()}) n USING (driver_number)
            WHERE g.year = ? ORDER BY g.event_order, g.driver_number""",
        [year, year],
    )
    if not found:
        raise HTTPException(404, f"no season {year} in gold")
    return found


def folder_size(folder: Path, pattern: str) -> tuple[int, int]:
    """How many files under `folder` match, and their bytes together."""
    sizes = [f.stat().st_size for f in folder.rglob(pattern)]
    return len(sizes), sum(sizes)


@lru_cache(maxsize=1)
def catalog_now() -> list[dict]:
    """What is on disk, layer by layer. Counted once: the data changes only when a build is run by hand."""
    root = data_root()
    layers = []
    kinds = sorted(d for d in (root / "bronze").glob("*") if d.is_dir())
    bronze = []
    for kind in kinds:
        files, size = folder_size(kind, "*.json")
        bronze.append({"name": kind.name, "files": files, "bytes": size})
    layers.append({"layer": "bronze", "tables": bronze})
    for layer in ("silver", "gold"):
        tables = []
        for folder in sorted(d for d in (root / layer).glob("*") if d.is_dir()):
            files, size = folder_size(folder, "*.parquet")
            if not files:
                continue
            source = table(layer, folder.name)
            tables.append(
                {
                    "name": folder.name,
                    "files": files,
                    "bytes": size,
                    "rows": rows(f"SELECT count(*) AS n FROM {source}")[0]["n"],
                    "partitions": sum(1 for d in folder.glob("session_key=*") if d.is_dir()),
                    "columns": [
                        {"name": c["column_name"], "type": c["column_type"]}
                        for c in rows(f"DESCRIBE SELECT * FROM {source}")
                    ],
                }
            )
        layers.append({"layer": layer, "tables": tables})
    return layers


@app.get("/api/catalog")
def catalog() -> list[dict]:
    """Every table of every layer: bronze as files and bytes; silver and gold also with rows and columns."""
    return catalog_now()


def session_number(path: Path) -> int:
    digits = "".join(c for c in path.stem if c.isdigit())
    return int(digits) if digits else -1


def records(file: Path) -> list[dict]:
    """A collected file as OpenF1 sent it: a list of records."""
    return json.loads(file.read_text(encoding="utf-8"))


def moment(text: str) -> datetime:
    """An OpenF1 date as a UTC time without a zone, the way the parquet tables hold it."""
    return datetime.fromisoformat(text).astimezone(UTC).replace(tzinfo=None)


def around(file: Path, t: datetime) -> dict:
    """The last record of `file` at or before `t` and the first one after it."""
    dated = sorted((r for r in records(file) if r.get("date")), key=lambda r: moment(r["date"]))
    after = next((i for i, r in enumerate(dated) if moment(r["date"]) > t), len(dated))
    return {"before": dated[after - 1] if after else None, "after": dated[after] if after < len(dated) else None}


@lru_cache(maxsize=1)
def journey_now() -> dict:
    session = next(
        (s for s in list_sessions() if s["session_type"] == "Race" and s["has_location"]), None
    )
    if session is None:
        raise HTTPException(404, "no race with positions to follow")
    key = session["session_key"]
    middle = session["start_time"] + (session["end_time"] - session["start_time"]) / 2
    gold = rows(
        f"""SELECT * FROM {table("gold", "replay", key)}
            WHERE position = 1 AND x IS NOT NULL AND speed > 0
            ORDER BY abs(epoch(t) - epoch(?::TIMESTAMP)) LIMIT 1""",
        [middle],
    )
    if not gold:
        raise HTTPException(404, f"session {key} has no replay row to follow")
    (gold,) = gold
    number, t = gold["driver_number"], gold["t"]
    silver = rows(
        f"SELECT * FROM {table('silver', 'telemetry', key)} WHERE driver_number = ? AND t = ?",
        [number, t],
    )
    driver = rows(
        f"""SELECT driver_number, name_acronym, full_name, team_name, team_colour
            FROM {table("silver", "drivers")} WHERE session_key = ? AND driver_number = ?""",
        [key, number],
    )
    bronze = {}
    for kind in ("car_data", "location"):
        file = data_root() / "bronze" / kind / f"session_{key}" / f"driver_{number}.json"
        bronze[kind] = around(file, t) if file.is_file() else {"before": None, "after": None}
    return {
        "session": session,
        "driver": driver[0] if driver else {"driver_number": number},
        "t": t,
        "bronze": bronze,
        "silver": silver[0] if silver else None,
        "gold": gold,
    }


@app.get("/api/catalog/journey")
def journey() -> dict:
    """One moment of one car in every layer: the raw records around it, its telemetry row, its replay row.

    The moment is the leader of the newest race, halfway through it.
    """
    return journey_now()


SAMPLE_ROWS = {"bronze": 3, "silver": 5, "gold": 5}


@lru_cache(maxsize=64)
def sample_now(layer: str, name: str) -> dict:
    root = data_root()
    folder = root / layer / name
    if layer not in SAMPLE_ROWS or name not in {d.name for d in (root / layer).glob("*") if d.is_dir()}:
        raise HTTPException(404, f"no such table: {layer}.{name}")
    newest = next((s["session_key"] for s in list_sessions() if s["session_type"] == "Race"), None)
    take = SAMPLE_ROWS[layer]
    if layer == "bronze":
        files = sorted(folder.rglob("*.json"), key=lambda f: (session_number(f.parent), session_number(f)))
        own = [f for f in files if f"session_{newest}" in (f.stem, f.parent.name)]
        file = own[0] if own else (files[-1] if files else None)
        found = records(file) if file else []
        start = max(0, len(found) // 2 - take // 2)
        return {
            "source": file.relative_to(root).as_posix() if file else None,
            "total": len(found),
            "rows": found[start : start + take],
        }
    part = folder / f"session_key={newest}"
    source = table(layer, name)
    names = {c["column_name"] for c in rows(f"DESCRIBE SELECT * FROM {source}")}
    where = ""
    if (
        newest is not None
        and "session_key" in names
        and rows(f"SELECT 1 FROM {source} WHERE session_key = {int(newest)} LIMIT 1")
    ):
        where = f" WHERE session_key = {int(newest)}"
    total = rows(f"SELECT count(*) AS n FROM {source}{where}")[0]["n"]
    start = max(0, total // 2 - take // 2)
    return {
        "source": f"{layer}/{name}" + (f"/session_key={newest}" if part.is_dir() else ""),
        "session_key": newest if where or part.is_dir() else None,
        "total": total,
        "rows": rows(f"SELECT * FROM {source}{where} LIMIT {take} OFFSET {start}"),
    }


@app.get("/api/catalog/sample/{layer}/{name}")
def sample(layer: str, name: str) -> dict:
    """A few real rows from the middle of one table, from the newest race where the table has it.

    Bronze answers with records as OpenF1 sent them; silver and gold with parquet rows.
    """
    return sample_now(layer, name)


def serve_web(folder: Path) -> None:
    """Answer with the built dashboard too: its files, and index.html for any other page address."""
    folder = folder.resolve()

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(404, f"no such address: /{path}")
        file = (folder / path).resolve()
        if file.is_file() and folder in file.parents:
            return FileResponse(file)
        return FileResponse(folder / "index.html")


def main() -> None:
    import uvicorn

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8200)
    parser.add_argument(
        "--web", type=Path, help="folder of the built dashboard (web/dist)"
    )
    args = parser.parse_args()
    if args.web:
        if not (args.web / "index.html").is_file():
            parser.error(
                f"no index.html in {args.web}: build the dashboard first (npm run build in web/)"
            )
        serve_web(args.web)
    uvicorn.run(app, host=args.host, port=args.port)
