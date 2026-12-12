import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { Attribution } from "./Attribution";
import { Compare } from "./pages/Compare";
import { GrandPrix } from "./pages/GrandPrix";
import { Season } from "./pages/Season";

export function App() {
  return (
    <div className="shell">
      <nav className="tabs">
        <NavLink to="/grand-prix">그랑프리 리뷰</NavLink>
        <NavLink to="/compare">드라이버 비교</NavLink>
        <NavLink to="/season">시즌</NavLink>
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
