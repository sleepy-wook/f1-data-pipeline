import { Link, NavLink, Route, Routes } from "react-router-dom";
import { Attribution } from "./Attribution";
import { Compare } from "./pages/Compare";
import { Data } from "./pages/Data";
import { GrandPrix } from "./pages/GrandPrix";
import { Home } from "./pages/Home";
import { Season } from "./pages/Season";

export function App() {
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link className="brand" to="/">
            F1 Review<i>비공식</i>
          </Link>
          <nav className="tabs" aria-label="화면">
            <NavLink to="/grand-prix">그랑프리 리뷰</NavLink>
            <NavLink to="/compare">드라이버 비교</NavLink>
            <NavLink to="/season">시즌</NavLink>
            <NavLink to="/data">데이터</NavLink>
          </nav>
        </div>
      </header>
      <div className="shell">
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/grand-prix/:sessionKey?" element={<GrandPrix />} />
          <Route path="/compare/:sessionKey?" element={<Compare />} />
          <Route path="/season/:year?" element={<Season />} />
          <Route path="/data" element={<Data />} />
        </Routes>
      </main>
      <Attribution />
      </div>
    </>
  );
}
