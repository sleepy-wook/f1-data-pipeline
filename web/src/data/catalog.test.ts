import { arrows, path } from "./catalog";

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
