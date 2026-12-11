from f1_dashboard.silver import telemetry_session_keys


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
