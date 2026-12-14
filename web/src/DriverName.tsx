import { useState } from "react";

const word = (w: string) => w.charAt(0) + w.slice(1).toLowerCase();

/** "Lando NORRIS" -> first "Lando", last "Norris". OpenF1 writes the family name in capitals; without a full name the three letters stand in. */
export function nameParts(full: string | null | undefined, acronym: string): { first: string; last: string } {
  const words = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { first: "", last: acronym };
  let cut = words.findIndex((w) => w.length > 1 && w === w.toUpperCase());
  if (cut < 0) cut = words.length - 1;
  return { first: words.slice(0, cut).join(" "), last: words.slice(cut).map(word).join(" ") };
}

export const lastName = (full: string | null | undefined, acronym: string) => nameParts(full, acronym).last;

export const fullName = (full: string | null | undefined, acronym: string) => {
  const { first, last } = nameParts(full, acronym);
  return first ? `${first} ${last}` : last;
};

/** A driver's photo on their team's colour; the family name's first letter when there is no photo or it does not load. */
export function Face({ src, letter, colour, size = 24 }: { src: string | null; letter: string; colour?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="face" style={{ width: size, height: size, background: `#${colour ?? "888888"}`, fontSize: size * 0.45 }}>
      {src && !failed ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} /> : letter}
    </span>
  );
}

/** `photo` given (an address, or null for none) puts the face in place of the colour mark. */
type Props = { full?: string | null; acronym: string; colour?: string | null; short?: boolean; photo?: string | null; size?: number };

/** A driver as the team's colour and their name, the family name heavier. `short` leaves the first name out. */
export function DriverName({ full, acronym, colour, short, photo, size }: Props) {
  const { first, last } = nameParts(full, acronym);
  return (
    <span className="driver">
      {photo === undefined ? (
        <i style={{ background: `#${colour ?? "888888"}` }} />
      ) : (
        <Face src={photo} letter={last.charAt(0)} colour={colour} size={size} />
      )}
      {!short && first && <span className="first">{first} </span>}
      <b>{last}</b>
    </span>
  );
}

/** Three letters on the team's colour, in whichever of black and white reads better on it. */
export function Tag({ acronym, colour }: { acronym: string; colour?: string | null }) {
  const back = colour ?? "888888";
  const light = [0.299, 0.587, 0.114].reduce((sum, part, i) => sum + part * parseInt(back.slice(i * 2, i * 2 + 2), 16), 0);
  return (
    <span className="tag" style={{ background: `#${back}`, color: light > 115 ? "#111111" : "#ffffff" }}>
      {acronym}
    </span>
  );
}
