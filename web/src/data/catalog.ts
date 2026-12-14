// What /api/catalog answers, and what the disk cannot say about a table: what it holds, what it is built from, who reads it.

export type Layer = "bronze" | "silver" | "gold";
export type Column = { name: string; type: string };
export type TableInfo = { name: string; files: number; bytes: number; rows?: number; partitions?: number; columns?: Column[] };
export type LayerInfo = { layer: Layer; tables: TableInfo[] };

/**
 * `from` names tables of the layer before, or of the same layer when written "gold.sessions".
 * `screens` are the screens the API answers straight from this table.
 */
export type Note = { what: string; from?: string[]; screens?: string[] };

export const SCREENS = ["그랑프리 리뷰", "드라이버 비교", "시즌"];

export const LAYERS: Record<Layer, { title: string; rules: string[] }> = {
  bronze: {
    title: "받은 그대로",
    rules: [
      "OpenF1 응답을 고치지 않고 JSON 파일로 저장해요. 요청 하나에 파일 하나예요.",
      "세션 단위 자료는 세션마다 파일 하나, car_data와 location은 세션과 드라이버마다 파일 하나예요.",
      "원본이 남아 있어서 다시 받지 않고도 silver를 몇 번이든 새로 만들 수 있어요.",
    ],
  },
  silver: {
    title: "타입을 맞추고 정리",
    rules: [
      "PySpark로 bronze JSON을 읽어 parquet 표로 만들어요. 정수는 INT, 시각은 UTC TIMESTAMP예요.",
      "예정 시작 6시간 전부터 예정 종료 6시간 뒤까지의 기록만 남겨요. 원본에 다른 날 기록이 섞여 있어요.",
      "telemetry는 연습을 뺀 세션만, 모든 차를 같은 0.25초 격자에 올려요. 2초 넘게 빈 곳은 잇지 않고, 늦게 시작한 차의 앞부분은 NULL이에요.",
    ],
  },
  gold: {
    title: "화면이 읽는 모양",
    rules: [
      "화면 하나가 필요한 것을 표 하나로 미리 만들어 둬요. API는 DuckDB로 parquet을 읽기만 해요. 대부분 이 표들이고, 이름 같은 작은 표는 silver에서 바로 읽어요.",
      "연습을 뺀 세션만 있어요. 다시 보기는 실제 출발 10초 전부터 세션 끝까지예요.",
      "포인트는 원본에 빠진 경주가 있어서 공식 순위에 규칙을 적용해 계산해요.",
    ],
  },
};

export const NOTES: Record<Layer, Record<string, Note>> = {
  bronze: {
    sessions: { what: "세션 목록과 일정. 연습, 예선, 스프린트, 결선" },
    meetings: { what: "그랑프리 주말. 이름, 국기와 서킷 그림의 주소" },
    drivers: { what: "세션별 드라이버. 이름, 팀, 팀 색, 사진 주소" },
    car_data: { what: "차의 속도, 기어, RPM. 1초에 서너 번" },
    location: { what: "차의 x, y 좌표. 1초에 서너 번" },
    position: { what: "순위가 바뀔 때마다 한 줄" },
    laps: { what: "랩마다 한 줄. 랩 시간과 섹터 시간" },
    race_control: { what: "레이스 컨트롤 메시지. 깃발, 세이프티 카, 페널티" },
    session_result: { what: "세션의 최종 결과" },
    intervals: { what: "앞차, 선두와의 시간 차" },
    pit: { what: "피트 스톱. 피트 레인을 나간 시각과 머문 시간" },
    weather: { what: "날씨" },
    championship_drivers: { what: "드라이버 챔피언십 순위" },
    championship_teams: { what: "팀 챔피언십 순위" },
  },
  silver: {
    sessions: { what: "세션마다 한 줄. 날짜를 TIMESTAMP로", from: ["sessions"], screens: ["그랑프리 리뷰", "드라이버 비교", "시즌"] },
    drivers: { what: "세션과 드라이버마다 한 줄. 이름, 팀, 팀 색", from: ["drivers"], screens: ["그랑프리 리뷰", "드라이버 비교", "시즌"] },
    position: { what: "순위가 유지된 구간마다 한 줄. 다음 변화 시각을 LEAD로 붙여 구간으로 만듦", from: ["position"] },
    race_control: { what: "메시지마다 한 줄. 랩 번호만 다른 중복은 합침", from: ["race_control"] },
    session_result: { what: "세션과 차마다 한 줄. 예선의 Q1, Q2, Q3처럼 모양이 섞인 열을 나눔", from: ["session_result"], screens: ["그랑프리 리뷰"] },
    laps: { what: "세션, 차, 랩마다 한 줄", from: ["laps"] },
    pit: { what: "피트 스톱마다 한 줄. 늘 같은 값인 두 시간 열을 하나로", from: ["pit", "sessions"], screens: ["그랑프리 리뷰"] },
    meetings: { what: "그랑프리 주말마다 한 줄. 이름, 국기와 서킷 그림의 주소", from: ["meetings"], screens: ["그랑프리 리뷰", "드라이버 비교"] },
    telemetry: { what: "세션, 차, 0.25초마다 한 줄. 속도, 기어, 좌표를 한 격자에", from: ["car_data", "location", "sessions"] },
  },
  gold: {
    sessions: {
      what: "세션마다 한 줄. 실제 출발과 종료 시각, 롤링 스타트인지, 그릴 좌표가 있는지",
      from: ["sessions", "race_control", "telemetry"],
      screens: ["그랑프리 리뷰", "드라이버 비교"],
    },
    replay: {
      what: "세션, 차, 0.25초마다 한 줄. 좌표, 속도, 그 순간의 순위, 향하는 방향",
      from: ["telemetry", "position", "gold.sessions"],
      screens: ["그랑프리 리뷰"],
    },
    race_control: {
      what: "메시지마다 한 줄. 실제 출발부터 몇 초 뒤인지를 붙임",
      from: ["race_control", "gold.sessions"],
      screens: ["그랑프리 리뷰"],
    },
    lap_positions: {
      what: "결선의 차와 랩마다 한 줄. 그 랩이 끝났을 때의 순위. 0랩은 출발 순서",
      from: ["sessions", "position", "laps", "gold.sessions"],
      screens: ["그랑프리 리뷰"],
    },
    track_outline: {
      what: "세션마다 서킷의 선. 좌표가 빠짐없는 가장 빠른 랩 하나의 좌표를 순서대로",
      from: ["gold.fastest_laps"],
      screens: ["그랑프리 리뷰", "드라이버 비교"],
    },
    fastest_laps: {
      what: "드라이버마다 가장 빠른 랩. 달린 거리에 따른 속도",
      from: ["sessions", "laps", "telemetry"],
      screens: ["그랑프리 리뷰", "드라이버 비교"],
    },
    lap_segments: {
      what: "그 랩을 거리로 25등분하고 구간마다 걸린 시간",
      from: ["gold.fastest_laps"],
      screens: ["드라이버 비교"],
    },
    season_points: {
      what: "시즌, 드라이버, 경주마다 한 줄. 그 경주의 포인트와 누적 포인트",
      from: ["sessions", "session_result", "laps", "drivers"],
      screens: ["시즌"],
    },
    season_summary: {
      what: "시즌과 드라이버마다 한 줄. 최종 순위, 우승, 포디움, 폴 포지션 횟수",
      from: ["sessions", "session_result", "laps", "gold.season_points"],
      screens: ["시즌"],
    },
  },
};

/** The tables of the next layer that read this one; none means it is collected but not used yet. */
export function readers(layer: Layer, name: string): string[] {
  const next = layer === "bronze" ? "silver" : layer === "silver" ? "gold" : null;
  const found: string[] = [];
  if (next) {
    for (const [table, note] of Object.entries(NOTES[next])) if (note.from?.includes(name)) found.push(`${next}.${table}`);
  }
  for (const [table, note] of Object.entries(NOTES[layer])) if (note.from?.includes(`${layer}.${name}`)) found.push(`${layer}.${table}`);
  return found;
}

/** Every arrow of the map: table to the table built from it, and table to the screen that reads it. Ids are "silver.telemetry", "screen.시즌". */
export function arrows(): [string, string][] {
  const out: [string, string][] = [];
  const before: Record<Layer, Layer | null> = { bronze: null, silver: "bronze", gold: "silver" };
  for (const layer of ["bronze", "silver", "gold"] as const) {
    for (const [table, note] of Object.entries(NOTES[layer])) {
      for (const source of note.from ?? []) out.push([source.includes(".") ? source : `${before[layer]}.${source}`, `${layer}.${table}`]);
      for (const screen of note.screens ?? []) out.push([`${layer}.${table}`, `screen.${screen}`]);
    }
  }
  return out;
}

/** `id` with everything it is built from and everything built from it, however many steps away. */
export function path(id: string, all: [string, string][] = arrows()): Set<string> {
  const found = new Set([id]);
  for (const forward of [true, false]) {
    const queue = [id];
    while (queue.length) {
      const at = queue.pop()!;
      for (const [a, b] of all) {
        const next = forward ? (a === at ? b : null) : b === at ? a : null;
        if (next && !found.has(next)) {
          found.add(next);
          queue.push(next);
        }
      }
    }
  }
  return found;
}

export type Sample = { source: string | null; session_key?: number | null; total: number; rows: Record<string, unknown>[] };
type Raw = Record<string, unknown> | null;
export type Journey = {
  session: { session_key: number; year: number; meeting_name: string | null; location: string; session_name: string };
  driver: { driver_number: number; full_name?: string; team_colour?: string | null };
  t: string;
  bronze: Record<"car_data" | "location", { before: Raw; after: Raw }>;
  silver: Record<string, unknown> | null;
  gold: Record<string, unknown>;
};

/** A table time as the API sends it ("2026-12-06T13:47:19.750000", UTC) or an OpenF1 date, in milliseconds. */
export function millis(text: string): number {
  return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : `${text}Z`);
}

/** A value of a row as text: times without the T and the spare zeros, long decimals cut to three places. */
export function shown(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(value)) {
    const [day, rest] = value.split("T");
    const [, clock, fraction = "", zone = ""] = /^([\d:]+)(?:\.(\d+))?(.*)$/.exec(rest ?? "")!;
    const ms = fraction.slice(0, 3).replace(/0+$/, "");
    return `${day} ${clock}${ms ? `.${ms.padEnd(3, "0")}` : ""}${zone}`;
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The value halfway rule of silver: between two raw records, by the share of time passed. Null when either side is missing. */
export function between(before: Raw, after: Raw, field: string, t: string): { a: number; b: number; share: number; value: number } | null {
  const a = before?.[field];
  const b = after?.[field];
  if (typeof a !== "number" || typeof b !== "number" || !before?.date || !after?.date) return null;
  const t0 = millis(String(before.date));
  const share = (millis(t) - t0) / (millis(String(after.date)) - t0);
  return { a, b, share, value: a + (b - a) * share };
}

export function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** 128288021 → "1억 2,829만", 256164 → "256,164". */
export function count(n: number): string {
  if (n < 1e7) return n.toLocaleString("ko-KR");
  const man = Math.round(n / 1e4);
  const rest = man % 1e4 ? `${(man % 1e4).toLocaleString("ko-KR")}만` : "";
  return man >= 1e4 ? `${Math.floor(man / 1e4)}억 ${rest}`.trim() : rest;
}
