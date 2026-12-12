import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { headers: { "content-type": "application/json" } })));
});

test.each(["/grand-prix", "/compare", "/season"])("%s shows where the data comes from and its licence", (path) => {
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

test("the look switch marks the page and is remembered; no pixel rule reaches the replay's canvases (F7)", () => {
  localStorage.clear();
  const show = () =>
    render(
      <MemoryRouter initialEntries={["/season"]}>
        <App />
      </MemoryRouter>,
    );
  const first = show();
  expect(document.documentElement.dataset.look).toBe("plain");
  fireEvent.click(screen.getByRole("button", { name: "도트" }));
  expect(document.documentElement.dataset.look).toBe("pixel");
  first.unmount();
  show();
  expect(screen.getByRole("button", { name: "도트" }).getAttribute("aria-pressed")).toBe("true");

  const rules = readFileSync("src/app.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const pixel = [...rules.matchAll(/^([^{}\n]*\[data-look="pixel"\][^{]*)\{/gm)].map((m) => m[1]!);
  expect(pixel.length).toBeGreaterThan(5);
  for (const selector of pixel) expect(selector).not.toMatch(/\.replay|canvas|\.stage|\.view|\.map/);
});
