import { render, screen } from "@testing-library/react";
import type { SessionDetail } from "../api";
import type { Clock } from "../useClock";
import { ReplayView } from "./ReplayView";

test("the replay says that sideways position is staged", () => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never; // jsdom has no canvas
  const session = { is_rolling_start: false, drivers: [] } as unknown as SessionDetail;
  const clock = { now: { current: 0 } } as Clock;
  const outline = Array.from({ length: 60 }, (_, i): [number, number] => [i * 100, 0]);
  render(
    <ReplayView
      session={session}
      replay={{ t0: 0, step: 0.25, steps: 0, cars: {} }}
      outline={outline}
      clock={clock}
      chosen={null}
    />,
  );
  expect(screen.getByRole("figure").textContent).toContain("좌우 위치는 연출");
});
