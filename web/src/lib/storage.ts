// Per-viewer preferences only (zoom, theme). Wrapped because storage can throw in private modes.
export function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`cd.${key}`);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(`cd.${key}`, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
