import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Attribution } from "./Attribution";
import { Compare } from "./pages/Compare";
import { GrandPrix } from "./pages/GrandPrix";
import { Season } from "./pages/Season";

type Look = "plain" | "pixel";
const LOOKS: [Look, string][] = [
  ["plain", "일반"],
  ["pixel", "도트"],
];

export function App() {
  // The look of everything outside the replay. It is an attribute on <html>; every rule of the pixel
  // look is written under it in app.css, and none of them may reach the replay's canvases.
  const [look, setLook] = useState<Look>(() => (localStorage.getItem("look") === "pixel" ? "pixel" : "plain"));
  useEffect(() => {
    document.documentElement.dataset.look = look;
    localStorage.setItem("look", look);
  }, [look]);
  return (
    <div className="shell">
      <nav className="tabs">
        <NavLink to="/grand-prix">그랑프리 리뷰</NavLink>
        <NavLink to="/compare">드라이버 비교</NavLink>
        <NavLink to="/season">시즌</NavLink>
        <span className="look" role="group" aria-label="화면 느낌">
          {LOOKS.map(([value, label]) => (
            <button type="button" key={value} aria-pressed={look === value} onClick={() => setLook(value)}>
              {label}
            </button>
          ))}
        </span>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/grand-prix" replace />} />
          <Route path="/grand-prix/:sessionKey?" element={<GrandPrix />} />
          <Route path="/compare/:sessionKey?" element={<Compare />} />
          <Route path="/season/:year?" element={<Season />} />
        </Routes>
      </main>
      <Attribution />
    </div>
  );
}
