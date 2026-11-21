/** Non-sensitive preferences in chrome.storage.local (synchronous cache + change events). */
import { DEFAULT_SETTINGS, type Settings } from './types';

const KEY = 'settings';
let cache: Settings = DEFAULT_SETTINGS;
let loaded: Promise<Settings> | null = null;
const listeners = new Set<(s: Settings) => void>();

const hasChrome = () => typeof chrome !== 'undefined' && !!chrome.storage?.local;

export function loadSettings(): Promise<Settings> {
  loaded ??= (async () => {
    if (hasChrome()) {
      const got = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
      cache = { ...DEFAULT_SETTINGS, ...got, syncCategories: { ...DEFAULT_SETTINGS.syncCategories, ...got?.syncCategories } };
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[KEY]) {
          cache = { ...DEFAULT_SETTINGS, ...(changes[KEY].newValue as Partial<Settings>) };
          for (const l of listeners) l(cache);
        }
      });
    }
    return cache;
  })();
  return loaded;
}

export const getSettings = (): Settings => cache;

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  await loadSettings();
  cache = { ...cache, ...patch };
  if (hasChrome()) await chrome.storage.local.set({ [KEY]: cache });
  for (const l of listeners) l(cache);
  return cache;
}

export function onSettings(fn: (s: Settings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test helper */
export function _setSettingsForTests(s: Partial<Settings>) {
  cache = { ...DEFAULT_SETTINGS, ...s };
}
