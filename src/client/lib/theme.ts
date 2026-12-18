export type ThemePreference = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'barterverse.theme.v1';

function syncThemeColorMeta(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const effective = resolveEffectiveTheme(pref);
  const color = effective === 'dark' ? '#090d16' : '#f6f7fb';
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  for (const meta of metas) {
    if (pref === 'system') {
      const media = meta.getAttribute('media') ?? '';
      if (media.includes('dark')) {
        meta.content = '#090d16';
      } else {
        meta.content = '#f6f7fb';
      }
    } else {
      meta.content = color;
    }
  }
}

export function getStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

export function applyTheme(pref: ThemePreference): void {
  const root = document.documentElement;
  if (pref === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', pref);
  }
  syncThemeColorMeta(pref);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignore storage access errors
  }
}

export function resolveEffectiveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
