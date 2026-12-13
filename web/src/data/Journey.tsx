import { type Column, type Journey as Moment, type LayerInfo, between, shown } from "./catalog";

// the fields a reader can follow from one layer to the next
const CARRIED = new Set(["date", "t", "speed", "x", "y"]);

/** One raw record, printed as the JSON it is. */
function Record({ record }: { record: Record<string, unknown> }) {
  const keys = Object.keys(record);
  return (
    <pre>
      {"{\n"}
      {keys.map((key, i) => (
        <span key={key} className={CARRIED.has(key) ? "carried" : undefined}>
          {"  "}
          <i>"{key}"</i>: {JSON.stringify(record[key])}
          {i < keys.length - 1 ? "," : ""}
          {"\n"}
        </span>
      ))}
      {"}"}
    </pre>
  );
}

function Raw({ kind, pair, fields }: { kind: string; pair: Moment["bronze"]["car_data"]; fields: string[] }) {
  if (!pair.before) return null;
  return (
    <figure>
      <figcaption>
        <code>{kind}</code> 바로 앞 기록
      </figcaption>
      <Record record={pair.before} />
      {pair.after && (
        <p className="next">
          다음 기록 <b>{shown(pair.after.date).slice(11, 23)}</b> · {fields.map((field) => `${field} ${shown(pair.after![field])}`).join(" · ")}
        </p>
      )}
    </figure>
  );
}

function Row({ row, columns }: { row: Record<string, unknown>; columns: Column[] }) {
  const names = columns.length ? columns : Object.keys(row).map((name) => ({ name, type: "" }));
  return (
    <dl>
      {names.map(({ name, type }) => (
        <div key={name} className={CARRIED.has(name) ? "carried" : undefined}>
          <dt>
            <code>{name}</code>
            <span>{type}</span>
          </dt>
          <dd className={row[name] === null ? "none" : undefined}>{shown(row[name])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The same moment of one car in bronze, silver and gold, side by side, so that what each step does shows in real values. */
export function Journey({ moment, catalog }: { moment: Moment; catalog: LayerInfo[] }) {
  const columns = (layer: string, name: string) => catalog.find((entry) => entry.layer === layer)?.tables.find((table) => table.name === name)?.columns ?? [];
  const { session, driver, bronze, silver, gold, t } = moment;
  // shown only when the rule written here gives the value that is really in silver
  const sums = (["speed", "x"] as const).flatMap((field) => {
    const pair = field === "speed" ? bronze.car_data : bronze.location;
    const found = between(pair.before, pair.after, field, t);
    const real = silver?.[field];
    return found && typeof real === "number" && Math.abs(found.value - real) < 0.06 ? [{ field, ...found, real }] : [];
  });
  return (
    <section className="journey" aria-label="한 순간이 세 단계를 지나는 모습">
      <h2>
        한 순간을 따라가기
        <span className="hint">
          {session.year} {session.meeting_name ?? session.location} {session.session_name} ·{" "}
          <b style={{ boxShadow: `inset 3px 0 0 #${driver.team_colour ?? "8b939d"}` }}>{driver.full_name ?? `${driver.driver_number}번 차`}</b> · {shown(t).slice(11)} UTC, 이때 선두
        </span>
      </h2>
      <ol>
        <li>
          <header>
            <b>Bronze</b>
            <span>OpenF1이 준 JSON 그대로</span>
          </header>
          <Raw kind="car_data" pair={bronze.car_data} fields={["speed"]} />
          <Raw kind="location" pair={bronze.location} fields={["x", "y"]} />
          <p className="say">속도와 좌표가 따로 오고, 기록 시각도 서로 달라요. 시각은 글자예요.</p>
        </li>
        <li>
          <header>
            <b>Silver</b>
            <span>
              <code>telemetry</code>의 한 줄
            </span>
          </header>
          {silver ? <Row row={silver} columns={columns("silver", "telemetry")} /> : <p className="say">이 순간의 줄이 없어요.</p>}
          {sums.map(({ field, a, b, share, real }) => (
            <p key={field} className="sum">
              <code>{field}</code> {shown(a)}에서 {shown(b)}로 가는 길의 {Math.round(share * 100)}% 지점 = <b>{shown(real)}</b>
            </p>
          ))}
          <p className="say">두 자료를 같은 0.25초 칸에 올려 한 줄로 합쳐요. 칸의 값은 앞뒤 두 기록 사이를 지난 시간만큼 이은 값이고, 시각은 TIMESTAMP가 돼요.</p>
        </li>
        <li>
          <header>
            <b>Gold</b>
            <span>
              <code>replay</code>의 한 줄
            </span>
          </header>
          <Row row={gold} columns={columns("gold", "replay")} />
          <p className="say">그 순간의 순위와 차가 향한 방향(도)이 붙어요. 다시 보기는 이 줄을 그대로 그려요.</p>
        </li>
      </ol>
    </section>
  );
}
