/**
 * Input normalization for Persian/Arabic digits and separators.
 * Canonical numbers are always stored; display formatting is separate.
 */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(s: string): string {
  let out = '';
  for (const ch of s) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    const a = ARABIC_DIGITS.indexOf(ch);
    out += p >= 0 ? String(p) : a >= 0 ? String(a) : ch;
  }
  return out;
}

/**
 * Parses user-typed numbers. `٫` (Arabic decimal), `،`, and `,` are all
 * treated as the decimal separator: these inputs never carry thousands
 * separators. Returns null for anything that isn't a single finite number.
 */
export function parseLocalizedNumber(raw: string): number | null {
  const s = normalizeDigits(raw).trim().replace(/[٫،,]/g, '.').replace(/‌/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function toPersianDigits(s: string | number): string {
  return String(s).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]!);
}

/**
 * Search key for exercise names: case-folded, Arabic yeh/kaf mapped to Persian,
 * diacritics removed, ZWNJ and whitespace collapsed to single spaces.
 * The original display name is never changed.
 */
export function normalizeSearchKey(name: string): string {
  return normalizeDigits(name)
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[‌​\s_-]+/g, ' ')
    .trim();
}
