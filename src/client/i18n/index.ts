import { en, type TranslationKey } from './en';

export type { TranslationKey };
export type Locale = 'en';

const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
  en,
};

const INTL_LOCALES: Record<Locale, string> = {
  en: 'en-US',
};

let activeLocale: Locale = 'en';

export function getActiveLocale(): Locale {
  return activeLocale;
}

export function setActiveLocale(locale: Locale): void {
  activeLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

export function getIntlLocale(locale: Locale = activeLocale): string {
  return INTL_LOCALES[locale] ?? INTL_LOCALES.en;
}

export function t(
  key: TranslationKey,
  params?: Record<string, string | number>,
  locale: Locale = activeLocale,
): string {
  const dict = dictionaries[locale] ?? en;
  let template = dict[key] ?? en[key] ?? key;
  if (!params) {
    return template;
  }
  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replaceAll(`{${paramKey}}`, String(paramValue));
  }
  return template;
}
