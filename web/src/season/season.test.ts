import { seasonEvents, seasonLeaders, standingsAfter, type PointsRow, type SummaryRow } from "./season";

const row = (event_order: number, driver_number: number, points: number, team = "A"): PointsRow => ({
  event_order,
  session_key: 100 + event_order,
  location: `Place ${event_order}`,
  session_name: event_order === 2 ? "Sprint" : "Race",
  driver_number,
  name_acronym: `D${driver_number}`,
  team_name: team,
  team_colour: team === "A" ? "FF0000" : "0000FF",
  position: null,
  points,
  total_points: 0,
});

// driver 3 misses the sprint and changes team for the last race
const season = [row(1, 1, 25), row(1, 2, 18), row(1, 3, 15), row(2, 1, 7), row(2, 2, 8), row(3, 1, 0), row(3, 2, 25), row(3, 3, 18, "B")];

test("the standings after every event are the sum of the points scored so far (F5)", () => {
  expect(seasonEvents(season).map((e) => [e.order, e.session_name])).toEqual([[1, "Race"], [2, "Sprint"], [3, "Race"]]);
  for (const done of [0, 1, 2, 3]) {
    for (const bar of standingsAfter(season, done)) {
      const sum = season.filter((r) => r.driver_number === bar.driver && r.event_order <= done).reduce((s, r) => s + r.points, 0);
      expect(bar.points).toBe(sum);
    }
  }
  expect(standingsAfter(season, 3).map((b) => [b.name, b.points, b.rank])).toEqual([["D2", 51, 0], ["D3", 33, 1], ["D1", 32, 2]]);
});

test("between two events the points grow in proportion, and a driver shows the team they last drove for", () => {
  const half = standingsAfter(season, 2.5);
  expect(half.find((b) => b.driver === 2)!.points).toBe(18 + 8 + 12.5);
  expect(standingsAfter(season, 2).find((b) => b.driver === 3)!.colour).toBe("FF0000");
  expect(standingsAfter(season, 3).find((b) => b.driver === 3)!.colour).toBe("0000FF");
});

test("season leaders list everyone tied for the most, and nobody when the most is zero", () => {
  const s = (driver_number: number, wins: number, poles: number) => ({ driver_number, wins, poles, podiums: 0, sprint_wins: 0, fastest_laps: 0, dnfs: 0 }) as SummaryRow;
  const leaders = seasonLeaders([s(1, 3, 0), s(2, 3, 0), s(3, 1, 0)]);
  expect(leaders.find((l) => l.label === "우승")!.drivers.map((d) => d.driver_number)).toEqual([1, 2]);
  expect(leaders.find((l) => l.label === "폴 포지션")!.drivers).toEqual([]);
});
