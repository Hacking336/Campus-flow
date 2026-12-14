import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";

interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** True when the data came from the saved copy because the network failed. */
  stale: boolean;
  reload: () => void;
  setData: (value: T | null) => void;
}

/* The counter is a phone on a weak campus network. Every successful read is
   kept, and a failed read falls back to the saved copy instead of an error
   screen. The page shows the "saved data" banner so nobody acts on old counts
   without knowing. */
const CACHE_PREFIX = "campusflow.cache:";

function readCache<T>(path: string): T | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${path}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; data: T };
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeCache(path: string, data: unknown) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${path}`, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* storage is full or blocked; the app still works without the cache */
  }
}

export function clearApiCache() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    /* ignore */
  }
}

export function useApi<T>(path: string | null, deps: unknown[] = []): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [stale, setStale] = useState(false);
  const [nonce, setNonce] = useState(0);
  const requestId = useRef(0);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    let active = true;
    setLoading(true);
    setError(null);

    api<T>(path)
      .then((payload) => {
        if (!(active && id === requestId.current)) return;
        setData(payload);
        setStale(false);
        writeCache(path, payload);
      })
      .catch((err: unknown) => {
        if (!(active && id === requestId.current)) return;
        const saved = readCache<T>(path);
        if (saved) {
          setData(saved);
          setStale(true);
          setError(null);
        } else {
          setError(err instanceof ApiError ? err.message : "Unable to load this page.");
        }
      })
      .finally(() => {
        if (active && id === requestId.current) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce, ...deps]);

  return { data, error, loading, stale, reload, setData };
}
