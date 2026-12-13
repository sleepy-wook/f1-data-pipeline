import { arrows, between, path, shown } from "./catalog";

test("a table's path is everything it is built from and everything built from it, through to the screens", () => {
  const all: [string, string][] = [
    ["bronze.a", "silver.a"],
    ["bronze.b", "silver.b"],
    ["silver.a", "gold.x"],
    ["gold.x", "gold.y"],
    ["gold.y", "screen.one"],
    ["silver.b", "screen.two"],
  ];
  expect([...path("silver.a", all)].sort()).toEqual(["bronze.a", "gold.x", "gold.y", "screen.one", "silver.a"]);
  expect([...path("screen.two", all)].sort()).toEqual(["bronze.b", "screen.two", "silver.b"]);
});

test("the real map reaches the replay from the raw car data, and leaves what is not used on its own", () => {
  expect(path("bronze.car_data").has("gold.replay")).toBe(true);
  expect(path("bronze.car_data").has("screen.그랑프리 리뷰")).toBe(true);
  expect(path("bronze.weather").size).toBe(1);
  expect(arrows().every(([a, b]) => a !== b)).toBe(true);
});

test("a grid value sits between the two raw records by the share of time passed", () => {
  const before = { date: "2026-12-06T13:47:19.500000+00:00", speed: 300 };
  const after = { date: "2026-12-06T13:47:20.000000+00:00", speed: 310 };
  expect(between(before, after, "speed", "2026-12-06T13:47:19.750000")).toEqual({ a: 300, b: 310, share: 0.5, value: 305 });
  expect(between(before, null, "speed", "2026-12-06T13:47:19.750000")).toBeNull();
});

test("row values are written short: times without the T, decimals to three places, nothing as NULL", () => {
  expect(shown("2026-12-06T13:47:19.750000")).toBe("2026-12-06 13:47:19.750");
  expect(shown("2026-12-06T13:47:19+00:00")).toBe("2026-12-06 13:47:19+00:00");
  expect(shown(2434.9777777)).toBe("2434.978");
  expect(shown(null)).toBe("NULL");
});
