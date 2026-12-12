import { fractions, gapAfter, lapText, pairColours, segmentColours, segmentWinners, TIE, valueAt, type Lap } from "./compare";

test("each part of the lap takes the colour of the driver who was quicker there", () => {
  const a = [3.1, 4.0, 2.5, 5.0];
  const b = [3.0, 4.2, 2.5, 5.3];
  const winners = segmentWinners(a, b);
  expect(winners).toEqual(["b", "a", "tie", "a"]);
  expect(segmentColours(winners, pairColours("ff8000", "e8002d"))).toEqual(["e8002d", "ff8000", TIE, "ff8000"]);
});

test("team-mates get different colours", () => {
  const colours = pairColours("FF8000", "ff8000");
  expect(colours.a).toBe("FF8000");
  expect(colours.b).not.toBe(colours.a);
  expect(pairColours(null, null).a).not.toBe(pairColours(null, null).b);
});

test("the gap after each part adds up to the difference between the laps", () => {
  const gaps = gapAfter([3.1, 4.0, 2.5], [3.0, 4.2, 2.5]);
  expect(gaps.map((g) => Number(g.toFixed(3)))).toEqual([-0.1, 0.1, 0.1]);
});

test("samples are placed by lap fraction and read between samples", () => {
  // 500 m after 5 s doing 360 km/h (100 m/s), 10 s lap: the last 5 s cover another 500 m -> 1000 m
  const lap: Lap = { lap_number: 3, lap_duration: 10, points: [[0, 300, 0, 0, 0], [500, 360, 5, 10, 20]] };
  const at = fractions(lap);
  expect(at).toEqual([0, 0.5]);
  expect(valueAt(lap, at, 0.25, 1)).toBe(330);
  expect(valueAt(lap, at, 0.9, 1)).toBe(360);
  expect(valueAt(lap, at, 0.25, 3)).toBe(5);
});

test("lap times read as minutes and seconds", () => {
  expect(lapText(87.335)).toBe("1:27.335");
  expect(lapText(60.5)).toBe("1:00.500");
});
