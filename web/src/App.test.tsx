import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { headers: { "content-type": "application/json" } })));
});

test.each(["/", "/grand-prix", "/compare", "/season", "/data"])("%s shows where the data comes from and its licence", (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  const credit = screen.getByRole("contentinfo");
  expect(credit.textContent).toContain("OpenF1");
  expect(credit.textContent).toContain("CC BY-NC-SA 4.0");
  expect(credit.textContent).toContain("비공식");
});
