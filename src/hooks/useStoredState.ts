import { useCallback, useState } from 'react';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/**
 * useState that survives a reload. With `key === null` it is a plain useState
 * (used by nested grids, which have nothing worth remembering).
 */
export function useStoredState<T>(key: string | null, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (key === null ? fallback : read(key, fallback)));

  const update = useCallback(
    (next: T) => {
      setValue(next);
      if (key === null) return;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the setting still applies until the page is closed.
      }
    },
    [key],
  );

  return [value, update];
}
