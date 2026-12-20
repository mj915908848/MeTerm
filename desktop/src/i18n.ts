import { en } from './locales/en.ts';
import { zh } from './locales/zh.ts';

const translations = { en, zh };
export type Language = keyof typeof translations;
export type Translations = typeof en;

const LANGUAGE_KEY = 'meterm-language';

let currentLanguage: Language = 'en';

export function initLanguage(): void {
  const stored = localStorage.getItem(LANGUAGE_KEY) as Language;
  if (stored && translations[stored]) {
    currentLanguage = stored;
  } else {
    const browserLang = navigator.language.slice(0, 2) as Language;
    if (translations[browserLang]) {
      currentLanguage = browserLang;
    }
  }
}

export function setLanguage(lang: Language): void {
  if (translations[lang]) {
    currentLanguage = lang;
    localStorage.setItem(LANGUAGE_KEY, lang);
  }
}

export function getLanguage(): Language {
  return currentLanguage;
}

/** Static labels only. Searching a setting should never index the user's field values. */
export function translatedLabels(language: Language = currentLanguage): Map<string, string> {
  const labels = new Map<string, string>();
  for (const key of Object.keys(translations.en) as (keyof Translations)[]) {
    const label = translations[language][key];
    labels.set(label, [labels.get(label), translations.en[key], translations.zh[key]].join(' '));
  }
  return labels;
}

export function t(key: keyof Translations): string {
  return translations[currentLanguage][key];
}

/** `t()` with `{name}` placeholders filled in; unknown placeholders are left as-is. */
export function tf(key: keyof Translations, vars: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function getAvailableLanguages(): { value: Language; label: string }[] {
  return [
    { value: 'en', label: 'English' },
    { value: 'zh', label: '中文' },
  ];
}

export function getCurrentTranslations(): Translations {
  return translations[currentLanguage];
}
