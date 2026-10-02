import { useEffect, useId, useState, type ReactNode } from 'react';
import { parseLocalizedNumber, toPersianDigits } from '@/domain/numberInput';
import type { Language } from '@/domain/types';

interface Props {
  label: ReactNode;
  value: number | null;
  onChange: (v: number | null) => void;
  lang: Language;
  unit?: string | undefined;
  hint?: ReactNode | undefined;
  error?: ReactNode | undefined;
  step?: number | undefined;
  min?: number | undefined;
  max?: number | undefined;
  decimals?: number | undefined;
  required?: boolean | undefined;
  autoFocus?: boolean | undefined;
  /** Fixed element id (default: generated). */
  id?: string | undefined;
}

/**
 * Text input for numbers that accepts Persian/Arabic digits and separators.
 * Keeps the raw text while editing, emits a canonical number (or null).
 */
export function NumberField({ label, value, onChange, lang, unit, hint, error, step, min, max, decimals = 1, required, autoFocus, id: fixedId }: Props) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const [text, setText] = useState(() => display(value, lang, decimals));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(display(value, lang, decimals));
  }, [value, lang, decimals, focused]);

  const invalid = text.trim() !== '' && parseLocalizedNumber(text) === null;

  return (
    <div className="field">
      <label htmlFor={id}>
        {label} {unit && <span className="muted">({unit})</span>}
      </label>
      <input
        id={id}
        className="cyber-input"
        inputMode="decimal"
        dir="ltr"
        value={text}
        required={required}
        autoFocus={autoFocus}
        aria-invalid={invalid || !!error}
        aria-describedby={hint || error ? `${id}-desc` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          const n = parseLocalizedNumber(text);
          onChange(n === null ? null : snap(n, step, min, max));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseLocalizedNumber(e.target.value);
          if (n !== null || e.target.value.trim() === '') onChange(n);
        }}
      />
      {(hint || error) && (
        <div id={`${id}-desc`}>
          {error ? <span className="error">{error}</span> : <span className="hint">{hint}</span>}
        </div>
      )}
    </div>
  );
}

function display(v: number | null, lang: Language, decimals: number): string {
  if (v === null) return '';
  const s = Number.isInteger(v) ? String(v) : v.toFixed(decimals).replace(/\.?0+$/, '');
  return lang === 'fa' ? toPersianDigits(s) : s;
}

function snap(n: number, step?: number, min?: number, max?: number): number {
  let v = n;
  if (step && step > 0) v = Math.round(v / step) * step;
  if (min !== undefined) v = Math.max(min, v);
  if (max !== undefined) v = Math.min(max, v);
  return Math.round(v * 1000) / 1000;
}
