type Props<T> = { label: string; options: [T, string][]; value: T | null; onChange: (value: T) => void };

/** A row of buttons of which one is on: for a handful of choices that should all be visible. */
export function Seg<T extends string | number>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
