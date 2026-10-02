import { describe, expect, it } from 'vitest';
import { normalizeDigits, normalizeSearchKey, parseLocalizedNumber, toPersianDigits } from './numberInput';

describe('digits', () => {
  it('maps Persian and Arabic-Indic digits', () => {
    expect(normalizeDigits('۸۲٫۵')).toBe('82٫5');
    expect(normalizeDigits('٨٢')).toBe('82');
    expect(toPersianDigits(82.5)).toBe('۸۲.۵');
  });
});

describe('parseLocalizedNumber', () => {
  it('accepts Persian input with Arabic decimal separator', () => {
    expect(parseLocalizedNumber('۸۲٫۵')).toBe(82.5);
    expect(parseLocalizedNumber('٨٢,٥')).toBe(82.5);
    expect(parseLocalizedNumber(' 1,5 ')).toBe(1.5);
    expect(parseLocalizedNumber('2.25')).toBe(2.25);
    expect(parseLocalizedNumber('.5')).toBe(0.5);
    expect(parseLocalizedNumber('۱۲')).toBe(12);
  });
  it('rejects anything that is not one number', () => {
    expect(parseLocalizedNumber('abc')).toBeNull();
    expect(parseLocalizedNumber('')).toBeNull();
    expect(parseLocalizedNumber('1.2.3')).toBeNull();
    expect(parseLocalizedNumber('1 2')).toBeNull();
    expect(parseLocalizedNumber('1e3')).toBeNull();
  });
});

describe('normalizeSearchKey', () => {
  it('unifies Arabic and Persian letter variants', () => {
    expect(normalizeSearchKey('پرس سينه')).toBe(normalizeSearchKey('پرس سینه'));
    expect(normalizeSearchKey('كول')).toBe(normalizeSearchKey('کول'));
  });
  it('treats ZWNJ, underscores and case as spacing/case noise', () => {
    expect(normalizeSearchKey('زیر‌بغل')).toBe('زیر بغل');
    expect(normalizeSearchKey('  Bench_Press ')).toBe('bench press');
    expect(normalizeSearchKey('Bench  press')).toBe('bench press');
  });
  it('strips diacritics', () => {
    expect(normalizeSearchKey('اسکُوات')).toBe('اسکوات');
  });
});
