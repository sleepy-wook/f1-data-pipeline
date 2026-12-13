from datetime import datetime, timedelta

import duckdb
import pytest
from fastapi.testclient import TestClient

from f1_dashboard import api

START = datetime(2026, 12, 6, 13, 0, 0)


def write(folder, sql):
    folder.mkdir(parents=True)
    duckdb.sql(
        f"COPY ({sql}) TO '{(folder / 'part.parquet').as_posix()}' (FORMAT parquet)"
    )


@pytest.fixture
def client(tmp_path, monkeypatch):
    """A data folder with one session (key 7): two cars, three replay steps, the second car's last one missing."""
    gold, silver = tmp_path / "gold", tmp_path / "silver"
    ts = lambda s: f"TIMESTAMP '{START + timedelta(seconds=s)}'"
    write(
        gold / "sessions",
        f"SELECT 7 AS session_key, {ts(0)} AS start_time, {ts(60)} AS end_time,"
        " false AS is_rolling_start, true AS has_location",
    )
    write(
        silver / "sessions",
        "SELECT 7 AS session_key, 2026 AS year, 'Yas Marina' AS location,"
        " 'United Arab Emirates' AS country_name, 'Yas Marina Circuit' AS circuit_short_name,"
        " 'Race' AS session_name, 'Race' AS session_type, 70 AS meeting_key",
    )
    # collected, but the API answers from silver: this file carries no name on purpose
    (tmp_path / "bronze" / "meetings").mkdir(parents=True)
    (tmp_path / "bronze" / "meetings" / "meeting_70.json").write_text('[{"meeting_key": 70}]')
    write(
        silver / "meetings",
        "SELECT 70 AS meeting_key, 'Abu Dhabi Grand Prix' AS meeting_name,"
        " 'https://img/flag.png' AS country_flag, 'https://img/track.png' AS circuit_image",
    )
    write(
        silver / "drivers",
        "SELECT 7 AS session_key, * FROM (VALUES (1, 'NOR', 'Lando NORRIS', 'McLaren', 'F47600', 'https://img/nor.png'),"
        " (16, 'LEC', 'Charles LECLERC', 'Ferrari', 'ED1131', NULL))"
        " t(driver_number, name_acronym, full_name, team_name, team_colour, headshot_url)",
    )
    write(
        silver / "session_result",
        "SELECT 7 AS session_key, * FROM (VALUES (1, false, false, false), (16, true, false, false))"
        " t(driver_number, dnf, dns, dsq)",
    )
    write(
        silver / "pit",
        f"SELECT 7 AS session_key, * FROM (VALUES (1, {ts(30)}, 20.5::DOUBLE), (16, {ts(40)}, NULL::DOUBLE))"
        " t(driver_number, date, lane_duration)",
    )
    replay = " UNION ALL ".join(
        f"SELECT {ts(s)} AS t, {d} AS driver_number, {x}::DOUBLE AS x, 5.0::DOUBLE AS y, 100.0::DOUBLE AS speed,"
        f" {p} AS position, 7.4::DOUBLE AS heading"
        for s, d, x, p in [
            (-0.5, 1, 10, 1),
            (-0.25, 1, 20, 1),
            (0, 1, 30, 1),
            (-0.5, 16, 0, 2),
            (-0.25, 16, 9, 2),
        ]
    )
    write(gold / "replay" / "session_key=7", replay)
    write(
        gold / "track_outline",
        "SELECT 7 AS session_key, * FROM (VALUES (0, 0.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE), (1, 0.5::DOUBLE, 100.0::DOUBLE, 0.0::DOUBLE))"
        " t(point, lap_fraction, x, y)",
    )
    write(
        gold / "race_control",
        f"SELECT 7 AS session_key, {ts(0)} AS date, 0.0::DOUBLE AS session_seconds, 1 AS lap_number,"
        " 'Flag' AS category, 'GREEN' AS flag, 'Track' AS scope, NULL::INTEGER AS sector,"
        " NULL::INTEGER AS qualifying_phase, NULL::INTEGER AS driver_number, 'GREEN LIGHT' AS message",
    )
    write(
        gold / "lap_positions",
        f"SELECT 7 AS session_key, 1 AS driver_number, 1 AS lap_number, {ts(30)} AS t, 1 AS position",
    )
    write(
        gold / "fastest_laps" / "session_key=7",
        f"SELECT * FROM (VALUES (1, 3, 80.0::DOUBLE, {ts(40)}, 0.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 250.0::DOUBLE, 1.0::DOUBLE, 2.0::DOUBLE),"
        f" (1, 3, 80.0::DOUBLE, {ts(41)}, 0.25::DOUBLE, 20.0::DOUBLE, 0.004::DOUBLE, 260.0::DOUBLE, 3.0::DOUBLE, 4.0::DOUBLE),"
        f" (16, 5, 81.0::DOUBLE, {ts(50)}, 0.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 240.0::DOUBLE, 1.0::DOUBLE, 2.0::DOUBLE))"
        " t(driver_number, lap_number, lap_duration, t, lap_seconds, distance_m, lap_fraction, speed, x, y)",
    )
    write(
        gold / "lap_segments",
        "SELECT 7 AS session_key, * FROM (VALUES (1, 1, 3.2::DOUBLE), (1, 0, 3.0::DOUBLE), (16, 0, 3.1::DOUBLE), (16, 1, 3.1::DOUBLE))"
        " t(driver_number, segment, seconds)",
    )
    write(
        gold / "season_summary",
        "SELECT 2026 AS year, 1 AS standing, 1 AS driver_number, 'NOR' AS name_acronym,"
        " 'McLaren' AS team_name, 'F47600' AS team_colour, 25.0::DOUBLE AS points, 1 AS races, 1 AS wins,"
        " 1 AS podiums, 0 AS poles, 0 AS sprint_wins, 1 AS fastest_laps, 0 AS dnfs, 1 AS best_finish",
    )
    write(
        gold / "season_points",
        "SELECT 2026 AS year, 1 AS event_order, 7 AS session_key, 'Yas Marina' AS location,"
        " 'Race' AS session_name, 1 AS driver_number, 'NOR' AS name_acronym, 'McLaren' AS team_name,"
        " 'F47600' AS team_colour, 1 AS position, 25.0::DOUBLE AS points, false AS points_rebuilt,"
        " 25.0::DOUBLE AS total_points",
    )
    monkeypatch.setenv("F1_DATA", str(tmp_path))
    api.replay_packed.cache_clear()
    api.catalog_now.cache_clear()
    api.journey_now.cache_clear()
    api.sample_now.cache_clear()
    return TestClient(api.app)


def test_sessions_carry_names_from_silver_and_whether_there_is_an_outline(client):
    (only,) = client.get("/api/sessions").json()
    assert (only["session_key"], only["location"], only["has_outline"]) == (
        7,
        "Yas Marina",
        True,
    )
    assert [
        d["name_acronym"] for d in client.get("/api/sessions/7").json()["drivers"]
    ] == ["NOR", "LEC"]


def test_pictures_come_as_addresses_with_the_weekend_name_and_none_where_unknown(
    client,
):
    one = client.get("/api/sessions/7").json()
    assert (one["meeting_name"], one["country_flag"], one["circuit_image"]) == (
        "Abu Dhabi Grand Prix",
        "https://img/flag.png",
        "https://img/track.png",
    )
    assert [d["headshot_url"] for d in one["drivers"]] == ["https://img/nor.png", None]
    assert (
        client.get("/api/seasons/2026/summary").json()[0]["headshot_url"]
        == "https://img/nor.png"
    )


def test_replay_puts_every_car_on_one_clock_with_null_where_a_car_has_no_row(client):
    replay = client.get("/api/sessions/7/replay").json()
    assert (replay["t0"], replay["step"], replay["steps"]) == (-0.5, 0.25, 3)
    assert replay["cars"]["1"]["x"] == [10, 20, 30]
    assert replay["cars"]["16"]["x"] == [0, 9, None]
    assert replay["cars"]["16"]["p"] == [2, 2, None]


def test_a_session_gold_does_not_have_is_404_on_every_session_address(client):
    for tail in (
        "",
        "/replay",
        "/outline",
        "/race-control",
        "/lap-positions",
        "/fastest-laps",
        "/lap-segments",
    ):
        assert client.get(f"/api/sessions/999{tail}").status_code == 404
    assert client.get("/api/seasons/1999/summary").status_code == 404


def test_session_tables_come_back_in_the_order_the_screens_draw_them(client):
    assert client.get("/api/sessions/7/outline").json() == [[0.0, 0.0], [100.0, 0.0]]
    assert (
        client.get("/api/sessions/7/race-control").json()[0]["message"] == "GREEN LIGHT"
    )
    assert client.get("/api/sessions/7/lap-positions").json() == [
        {"driver_number": 1, "lap_number": 1, "position": 1, "session_seconds": 30.0}
    ]
    assert client.get("/api/sessions/7/lap-segments").json() == {
        "1": [3.0, 3.2],
        "16": [3.1, 3.1],
    }


def test_fastest_laps_can_be_narrowed_to_the_drivers_being_compared(client):
    laps = client.get("/api/sessions/7/fastest-laps", params={"drivers": "1"}).json()
    assert list(laps) == ["1"]
    assert laps["1"]["lap_duration"] == 80.0
    assert laps["1"]["points"][1] == [20.0, 260.0, 0.25, 3.0, 4.0]
    assert (
        client.get("/api/sessions/7/fastest-laps", params={"drivers": "x"}).status_code
        == 422
    )


def test_season_addresses(client):
    assert client.get("/api/seasons").json() == [2026]
    summary = client.get("/api/seasons/2026/summary").json()[0]
    assert (summary["wins"], summary["full_name"]) == (
        1,
        "Lando NORRIS",
    )  # the name comes from silver
    points = client.get("/api/seasons/2026/points").json()[0]
    assert (points["total_points"], points["full_name"]) == (25.0, "Lando NORRIS")


def test_catalog_lists_each_layer_with_what_is_on_disk(client):
    layers = {entry["layer"]: entry["tables"] for entry in client.get("/api/catalog").json()}
    assert list(layers) == ["bronze", "silver", "gold"]
    meetings = layers["bronze"][0]
    assert (meetings["name"], meetings["files"]) == ("meetings", 1) and meetings["bytes"] > 0
    replay = next(t for t in layers["gold"] if t["name"] == "replay")
    assert (replay["rows"], replay["partitions"], replay["files"]) == (5, 1, 1)
    assert {"name": "session_key", "type": "BIGINT"} in replay["columns"]
    assert {"name": "x", "type": "DOUBLE"} in replay["columns"]


def test_one_moment_is_followed_from_the_raw_records_to_the_replay_row(client, tmp_path):
    at = lambda s: f"{(START + timedelta(seconds=s)).isoformat()}+00:00"
    folder = tmp_path / "bronze" / "car_data" / "session_7"
    folder.mkdir(parents=True)
    (folder / "driver_1.json").write_text(
        f'[{{"date": "{at(0.1)}", "speed": 104}}, {{"date": "{at(-0.3)}", "speed": 90}}, {{"date": "{at(-0.1)}", "speed": 96}}]'
    )
    write(
        tmp_path / "silver" / "telemetry" / "session_key=7",
        f"SELECT 1 AS driver_number, TIMESTAMP '{START}' AS t, 100.0::DOUBLE AS speed, 3 AS n_gear, 30.0::DOUBLE AS x, 5.0::DOUBLE AS y",
    )
    one = client.get("/api/catalog/journey").json()
    # the leader's replay row nearest the middle of the race, and the same car and time everywhere else
    assert (one["gold"]["driver_number"], one["gold"]["x"], one["driver"]["name_acronym"]) == (1, 30.0, "NOR")
    assert one["silver"]["speed"] == 100.0
    assert [one["bronze"]["car_data"][side]["speed"] for side in ("before", "after")] == [96, 104]
    assert one["bronze"]["location"] == {"before": None, "after": None}  # not collected: nothing invented


def test_a_table_shows_real_rows_and_only_tables_that_exist(client, tmp_path):
    (tmp_path / "bronze" / "pit").mkdir(parents=True)
    (tmp_path / "bronze" / "pit" / "session_7.json").write_text(
        '[{"driver_number": 1, "pit_duration": 20.5}, {"driver_number": 16, "pit_duration": null}]'
    )
    raw = client.get("/api/catalog/sample/bronze/pit").json()
    assert (raw["source"], raw["total"]) == ("bronze/pit/session_7.json", 2)
    assert raw["rows"][0]["pit_duration"] == 20.5  # as collected, not reshaped
    replay = client.get("/api/catalog/sample/gold/replay").json()
    assert (replay["source"], replay["total"], len(replay["rows"])) == ("gold/replay/session_key=7", 5, 5)
    assert client.get("/api/catalog/sample/gold/season_summary").json()["rows"][0]["name_acronym"] == "NOR"
    assert client.get("/api/catalog/sample/gold/nothing").status_code == 404
    assert client.get("/api/catalog/sample/secret/replay").status_code == 404


def test_the_built_dashboard_is_served_beside_the_api(client, tmp_path):
    site = tmp_path / "dist"
    (site / "assets").mkdir(parents=True)
    (site / "index.html").write_text("<title>F1</title>")
    (site / "assets" / "a.js").write_text("let a = 1")
    (tmp_path / "secret.txt").write_text("not for the web")
    api.serve_web(site)
    assert "<title>F1</title>" in client.get("/").text
    assert (
        "<title>F1</title>" in client.get("/season/2026").text
    )  # a page address, routed in the browser
    assert client.get("/assets/a.js").text == "let a = 1"
    assert "not for the web" not in client.get("/%2e%2e/secret.txt").text
    assert client.get("/api/health").json() == {"ok": True}
    assert client.get("/api/nothing").status_code == 404


def test_a_session_says_who_retired_and_when_each_car_was_in_the_pit_lane(client):
    one = client.get("/api/sessions/7").json()
    assert [d["result"] for d in one["drivers"]] == [None, "dnf"]
    # the record's time is when the car leaves the lane; a record without a duration is left out
    assert one["pits"] == [{"driver_number": 1, "start": 9.5, "end": 30.0}]
