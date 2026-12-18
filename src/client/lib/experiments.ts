const EXPERIMENTS_STORAGE_KEY = 'bv2_ui_experiments';

export function getStoredExperimentsMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const paramVal = params.get('experiments');
    if (paramVal === '1' || paramVal === 'true') {
      window.localStorage.setItem(EXPERIMENTS_STORAGE_KEY, 'true');
      return true;
    }
    if (paramVal === '0' || paramVal === 'false') {
      window.localStorage.removeItem(EXPERIMENTS_STORAGE_KEY);
      return false;
    }
    return window.localStorage.getItem(EXPERIMENTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveExperimentsMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(EXPERIMENTS_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(EXPERIMENTS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}
