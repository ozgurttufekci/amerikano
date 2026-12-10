/** Two languages, one set of keys. The Turkish dictionary must define every English key. */

import { usePrefs, type Lang } from '../prefs';
import { en, type Key } from './en';
import { tr } from './tr';

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, tr };

export type Params = Record<string, string | number>;
export type Translate = (key: Key, params?: Params) => string;

export function translate(lang: Lang, key: Key, params?: Params): string {
  const template = DICTIONARIES[lang][key] ?? en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** A translate function bound to the current language; re-renders when the language changes. */
export function useT(): Translate {
  const lang = usePrefs((state) => state.lang);
  return (key, params) => translate(lang, key, params);
}

/** For code outside React. */
export function tNow(key: Key, params?: Params): string {
  return translate(usePrefs.getState().lang, key, params);
}

export type { Key };
