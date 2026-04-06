import type { DedupeCache, DedupeCacheOptions } from './types.js';

export function createDedupeCache(options: DedupeCacheOptions = {}): DedupeCache {
  const { ttlMs = 5 * 60 * 1000, maxSize = 2000 } = options;
  const cache = new Map<string, { ts: number }>();

  return {
    check(key: string): boolean {
      const now = Date.now();
      const entry = cache.get(key);

      if (entry) {
        if (now - entry.ts < ttlMs) {
          cache.set(key, { ts: now });
          return true;
        }
        cache.delete(key);
      }

      if (cache.size >= maxSize) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }

      cache.set(key, { ts: now });
      return false;
    },
    delete(key: string): void {
      cache.delete(key);
    },
  };
}
