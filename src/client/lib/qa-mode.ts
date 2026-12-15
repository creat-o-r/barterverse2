const QA_MODE_STORAGE_KEY = 'bv2_qa_mode';

export function getStoredQaMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(QA_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveQaMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(QA_MODE_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(QA_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}
