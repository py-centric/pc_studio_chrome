export type StudioThemeMode = 'light' | 'dark' | 'contrast';

export const CALM_MODE_STORAGE_KEY = 'pycentric_calm_mode';

export function readCalmMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CALM_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function applyCalmMode(enabled: boolean): boolean {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.calm = enabled ? 'true' : 'false';
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CALM_MODE_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors in sandboxed frames.
    }
  }
  return enabled;
}

export function applyThemeMode(mode: StudioThemeMode, storageKey = 'pycentric_studio_theme'): StudioThemeMode {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.dataset.theme = mode;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey, mode);
    } catch {
      // Ignore storage errors.
    }
  }
  return mode;
}
