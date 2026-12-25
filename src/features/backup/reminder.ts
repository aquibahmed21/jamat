// When the last backup was downloaded on this device. A preference, not Jamaat data, so it stays out of IndexedDB.
const KEY = "jamat.lastBackup";

export function lastBackup(): number | null {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  } catch { return null; }
}

export function markBackup(at: number = Date.now()): void {
  try { localStorage.setItem(KEY, String(at)); } catch { /* private mode: the reminder just stays */ }
}
