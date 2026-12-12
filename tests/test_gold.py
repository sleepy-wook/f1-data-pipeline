from f1_dashboard.gold import rule_points


def test_points_follow_the_finishing_position():
    assert [rule_points("Race", 2025, p, False) for p in (1, 2, 10, 11)] == [
        25.0,
        18.0,
        1.0,
        0.0,
    ]
    assert [rule_points("Sprint", 2025, p, False) for p in (1, 8, 9)] == [
        8.0,
        1.0,
        0.0,
    ]
    assert rule_points("Race", 2025, None, False) == 0.0


def test_fastest_lap_point_needs_a_top_ten_finish_in_a_race_until_2024():
    assert rule_points("Race", 2024, 2, True) == 19.0
    assert rule_points("Race", 2024, 11, True) == 0.0
    assert rule_points("Race", 2025, 2, True) == 18.0
    assert rule_points("Sprint", 2024, 2, True) == 7.0
