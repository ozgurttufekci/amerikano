/** Preferences kept in this browser: language, sound and how the hand is sorted. */

import { create } from 'zustand';
import { getPref, setPref } from './sessions';

export type Lang = 'en' | 'tr';
export type SortMode = 'rank' | 'suit' | 'custom';

function initialLang(): Lang {
  const saved = getPref<string | null>('lang', null);
  if (saved === 'en' || saved === 'tr') return saved;
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('tr')
    ? 'tr'
    : 'en';
}

interface Prefs {
  lang: Lang;
  sound: boolean;
  sort: SortMode;
  name: string;
  setLang(lang: Lang): void;
  setSound(on: boolean): void;
  setSort(sort: SortMode): void;
  setName(name: string): void;
}

export const usePrefs = create<Prefs>((set) => ({
  lang: initialLang(),
  sound: getPref('sound', true),
  sort: getPref<SortMode>('sort', 'suit'),
  name: getPref('name', ''),
  setLang: (lang) => {
    setPref('lang', lang);
    document.documentElement.lang = lang;
    set({ lang });
  },
  setSound: (sound) => {
    setPref('sound', sound);
    set({ sound });
  },
  setSort: (sort) => {
    setPref('sort', sort);
    set({ sort });
  },
  setName: (name) => {
    setPref('name', name);
    set({ name });
  },
}));
