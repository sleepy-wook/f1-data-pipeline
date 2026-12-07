"""Draw the fastest lap's location points from bronze, to check the circuit shape by eye."""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta
from pathlib import Path

from matplotlib.figure import Figure

from f1_dashboard.collect import (
    DEFAULT_BRONZE_ROOT,
    Request,
    bronze_path,
    describe,
    latest_collected_session,
    read_json,
)


def fastest_lap(laps: list[dict], driver: int | None = None) -> dict:
    timed = [
        lap
        for lap in laps
        if lap.get("lap_duration")
        and lap.get("date_start")
        and (driver is None or lap["driver_number"] == driver)
    ]
    if not timed:
        raise ValueError("no timed laps to draw")
    return min(timed, key=lambda lap: lap["lap_duration"])


def lap_points(locations: list[dict], lap: dict) -> list[tuple[float, float]]:
    start = datetime.fromisoformat(lap["date_start"])
    end = start + timedelta(seconds=lap["lap_duration"])
    return [
        (point["x"], point["y"])
        for point in locations
        if start <= datetime.fromisoformat(point["date"]) < end
    ]


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Draw one lap from bronze as a PNG.")
    parser.add_argument(
        "--session-key", type=int, help="default: the latest collected session"
    )
    parser.add_argument(
        "--driver", type=int, help="default: whoever set the fastest lap"
    )
    parser.add_argument("--bronze-root", type=Path, default=DEFAULT_BRONZE_ROOT)
    parser.add_argument("--out", type=Path, default=Path("out"))
    args = parser.parse_args(argv)

    root = args.bronze_root
    if args.session_key is None:
        session = latest_collected_session(root)
    else:
        session = read_json(
            bronze_path(root, Request("sessions", {"session_key": args.session_key}))
        )[0]
    key = session["session_key"]

    lap = fastest_lap(
        read_json(bronze_path(root, Request("laps", {"session_key": key}))), args.driver
    )
    number = lap["driver_number"]
    locations = read_json(
        bronze_path(
            root, Request("location", {"session_key": key, "driver_number": number})
        )
    )
    points = lap_points(locations, lap)
    # ~3.7 location samples a second: a 90-second lap should give about 330 points.
    if len(points) < 50:
        raise SystemExit(
            f"only {len(points)} location points in the lap; look at the data first"
        )
    drivers = read_json(bronze_path(root, Request("drivers", {"session_key": key})))
    name = next(
        (d["name_acronym"] for d in drivers if d["driver_number"] == number),
        str(number),
    )

    figure = Figure(figsize=(8, 8))
    axes = figure.subplots()
    xs, ys = zip(*points)
    axes.plot(xs, ys, linewidth=2)
    axes.plot(xs[0], ys[0], "o", color="black")
    axes.set_aspect("equal")
    axes.axis("off")
    axes.set_title(
        f"{session['year']} {session['location']} {session['session_name']}\n"
        f"{name} lap {lap['lap_number']}, {lap['lap_duration']:.3f}s, {len(points)} points"
    )
    path = args.out / f"circuit_session_{key}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    figure.savefig(path, dpi=120)
    print(
        f"{describe(session)}: {name} lap {lap['lap_number']}, {len(points)} points -> {path}"
    )
