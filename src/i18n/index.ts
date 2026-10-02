import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Language } from '@/domain/types';
import en from './en.json';
import fa from './fa.json';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fa: { translation: fa } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** Switches language and mirrors the document for Persian. */
export function applyLanguage(lang: Language): void {
  void i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
}

export default i18n;
