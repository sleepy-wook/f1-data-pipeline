import type { SyntheticEvent } from "react";

// formula1.com has one white logo per team for these seasons (read off its teams' standings pages, 2026-12-13).
const LOGOS: Record<number, string[]> = {
  2025: ["mclaren", "mercedes", "redbullracing", "ferrari", "williams", "racingbulls", "astonmartin", "haasf1team", "kicksauber", "alpine"],
  2026: ["mercedes", "ferrari", "redbullracing", "mclaren", "racingbulls", "alpine", "haasf1team", "audi", "williams", "astonmartin", "cadillac"],
};

/** The address of a team's logo: that season's, or the nearest season that has one under the same name; null when none. */
export function teamLogo(team: string | null | undefined, year: number): string | null {
  const slug = (team ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const season = [year, 2025, 2026].find((y) => LOGOS[y]?.includes(slug));
  if (!slug || !season) return null;
  return `https://media.formula1.com/image/upload/c_lfill,w_64/q_auto/v1740000001/common/f1/${season}/${slug}/${season}${slug}logowhite.webp`;
}

/** For pictures served by someone else: one that does not load is taken out instead of showing a broken mark. */
export const hide = (event: SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.style.display = "none";
};

/** A team as its logo (when formula1.com has one) and its name. */
export function Team({ name, year }: { name: string | null | undefined; year: number }) {
  const logo = teamLogo(name, year);
  return (
    <span className="team-name" title={name ?? undefined}>
      {logo && <img src={logo} alt="" loading="lazy" onError={hide} />}
      <span>{name ?? ""}</span>
    </span>
  );
}
