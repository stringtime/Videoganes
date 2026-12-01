// localStorage wrapper that never throws (private mode, blocked storage, Node)
export function load(key, fallback) {
  try {
    const s = globalThis.localStorage?.getItem(key);
    return s ? JSON.parse(s) : fallback;
  } catch { return fallback; }
}

export function save(key, value) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
