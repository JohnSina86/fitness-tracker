import { format as formatG } from 'date-fns';
import { enGB } from 'date-fns/locale';
import { format as formatJ } from 'date-fns-jalali';
import { faIR } from 'date-fns-jalali/locale';
import { toDate } from '@/domain/calendar';
import { toPersianDigits } from '@/domain/numberInput';
import type { Calendar, Language, LocalDate } from '@/domain/types';

/** Number for display: fixed decimals, Persian digits and separator when `lang` is fa. */
export function fmtNum(n: number | null | undefined, lang: Language, decimals = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const s = n.toFixed(decimals);
  return lang === 'fa' ? toPersianDigits(s).replace('.', '٫') : s;
}

/** Local date for display in the chosen calendar. `pattern` is a date-fns pattern. */
export function fmtDate(d: LocalDate, calendar: Calendar, lang: Language, pattern = 'd MMM yyyy'): string {
  const date = toDate(d);
  const s = calendar === 'jalali' ? formatJ(date, pattern, { locale: faIR }) : formatG(date, pattern, { locale: enGB });
  return lang === 'fa' ? toPersianDigits(s) : s;
}

export function fmtMonth(d: LocalDate, calendar: Calendar, lang: Language): string {
  return fmtDate(d, calendar, lang, 'MMMM yyyy');
}
