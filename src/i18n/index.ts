import enLocale from '../locales/en.json';
import faLocale from '../locales/fa.json';
import { eventBus } from '../game/EventBus';
import type { GameTimeState } from '../types/game';
import { localizeDigits, setFormattingLocale } from '../utils/numberFormat';

export type GameLanguage = 'en' | 'fa';

const LANG_STORAGE_KEY = 'hashroom_language';
const DICTS: Record<GameLanguage, Record<string, unknown>> = {
  en: enLocale as unknown as Record<string, unknown>,
  fa: faLocale as unknown as Record<string, unknown>,
};

let activeLanguage: GameLanguage = 'en';

function readStoredLanguage(): GameLanguage | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(LANG_STORAGE_KEY);
      if (val === 'en' || val === 'fa') return val;
    }
  } catch {
    // ignore storage errors in headless/private contexts
  }
  return null;
}

function writeStoredLanguage(lang: GameLanguage): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    }
  } catch {
    // ignore
  }
}

export function initLanguage(preferred?: GameLanguage): GameLanguage {
  const resolved = preferred ?? readStoredLanguage() ?? 'en';
  setLanguage(resolved, false);
  return resolved;
}

export function getLanguage(): GameLanguage {
  return activeLanguage;
}

export function isRtl(lang: GameLanguage = activeLanguage): boolean {
  return lang === 'fa';
}

export function applyDocumentDirection(lang: GameLanguage): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'fa' ? 'rtl' : 'ltr';
  if (document.body) {
    document.body.dir = html.dir;
  }
  html.classList?.toggle('lang-fa', lang === 'fa');
  html.classList?.toggle('lang-en', lang === 'en');

  // Ensure the Phaser isometric canvas world always preserves its original spatial orientation
  const gameContainer = document.getElementById('game-container');
  if (gameContainer) {
    gameContainer.dir = 'ltr';
  }
}

export function setLanguage(lang: GameLanguage, emitEvent = true): void {
  activeLanguage = lang === 'fa' ? 'fa' : 'en';
  setFormattingLocale(activeLanguage);
  writeStoredLanguage(activeLanguage);
  applyDocumentDirection(activeLanguage);
  if (emitEvent) {
    eventBus.emit('language:changed', activeLanguage);
  }
}

function resolveKey(dict: Record<string, unknown>, key: string): string | null {
  const parts = key.split('.');
  let cur: unknown = dict;
  for (const part of parts) {
    if (typeof cur !== 'object' || cur === null || !(part in cur)) {
      return null;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' ? cur : null;
}

/**
 * Translates a dot-separated key with optional {{var}} interpolation.
 */
export function t(
  key: string,
  vars?: Record<string, string | number>,
  lang: GameLanguage = activeLanguage,
): string {
  let str =
    resolveKey(DICTS[lang], key) ??
    resolveKey(DICTS.en, key) ??
    key;

  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      const replacement = lang === 'fa' ? localizeDigits(String(v), 'fa') : String(v);
      str = str.replaceAll(`{{${k}}}`, replacement);
    }
  }
  return str;
}

const ALL_ITEM_CATEGORIES = [
  'machines',
  'racks',
  'cooling',
  'workstations',
  'decorations',
  'power',
  'foods',
  'floors',
  'roomUpgrades',
  'floorStyles',
  'wallpapers',
  'properties',
  'vehicles',
] as const;

/**
 * Translates a catalog item's name or description, falling back cleanly to the item's English definition.
 */
export function tItem(
  category: string,
  id: string,
  field: 'name' | 'desc',
  fallback: string,
  lang: GameLanguage = activeLanguage,
): string {
  const cats = category === 'all' ? ALL_ITEM_CATEGORIES : [category];
  for (const cat of cats) {
    const val =
      resolveKey(DICTS[lang], `items.${cat}.${id}.${field}`) ??
      resolveKey(DICTS.en, `items.${cat}.${id}.${field}`);
    if (val) return val;
  }
  return fallback;
}

/**
 * Formats an in-game date/time string according to active language & localized digits.
 */
export function formatLocalizedDate(
  time: Pick<GameTimeState, 'day' | 'month' | 'year' | 'hour' | 'minute'>,
  lang: GameLanguage = activeLanguage,
): string {
  const d = String(Math.floor(time.day)).padStart(2, '0');
  const m = String(Math.floor(time.month)).padStart(2, '0');
  const y = String(Math.floor(time.year));
  const hh = String(Math.floor(time.hour)).padStart(2, '0');
  const mm = String(Math.floor(time.minute)).padStart(2, '0');

  if (lang === 'fa') {
    return localizeDigits(`روز ${d}، ماه ${m}، سال ${y} • ${hh}:${mm}`, 'fa');
  }
  return `Day ${d}, Mon ${m}, Yr ${y} • ${hh}:${mm}`;
}
