import type { PersistStorage } from 'zustand/middleware';

/** Each store owns one key. Keep unreadable and newer profiles intact. The
 * in-memory store and the existing JSON export still work if storage is full. */
export function localPersistence(version: number) {
  let readOnly = false;
  let warned = false;
  function warn(name: string) {
    if (!warned) console.warn('Lokale Daten sind nur für diese Sitzung verfügbar.', name);
    warned = true;
  }
  const storage: PersistStorage<unknown, void> = {
    getItem(name) {
      if (typeof window === 'undefined') return null;
      readOnly = false;
      try {
        const text = window.localStorage.getItem(name);
        if (text === null) return null;
        const value = JSON.parse(text);
        const savedVersion = value?.version ?? 0;
        if (Number.isSafeInteger(savedVersion) && savedVersion >= 0 && savedVersion <= version &&
          value?.state && typeof value.state === 'object' && !Array.isArray(value.state)) {
          return { state: value.state, version: savedVersion };
        }
      } catch { /* Denied access or malformed JSON. */ }
      readOnly = true;
      warn(name);
      return null;
    },
    setItem(name, value) {
      if (readOnly || typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(name, JSON.stringify(value));
        warned = false;
      } catch {
        // Quota errors leave the last successful write in place. Retry on the
        // next user change, without evicting sessions or deleting other keys.
        warn(name);
      }
    },
    removeItem(name) {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.removeItem(name);
        readOnly = false;
      } catch { warn(name); }
    },
  };
  return { version, storage };
}
