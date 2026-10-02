import { useId, type ReactNode } from 'react';

interface Option<T extends string> {
  value: T;
  label: ReactNode;
}

interface Props<T extends string> {
  label: ReactNode;
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<Option<T>>;
  hint?: ReactNode;
}

/** Radio group styled as segmented buttons; keyboard and screen-reader semantics come from the radios. */
export function Segmented<T extends string>({ label, value, onChange, options, hint }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend><label>{label}</label></legend>
      <div className="seg" role="radiogroup">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </fieldset>
  );
}
