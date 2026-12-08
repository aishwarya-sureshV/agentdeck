/** Drops a Map's oldest entries (insertion order) past `max`, calling
 * `onEvict` for each, so app-lifetime caches stay bounded. */
export function capMap<K, V>(map: Map<K, V>, max: number, onEvict?: (value: V) => void) {
  while (map.size > max) {
    const oldest = map.keys().next();
    if (oldest.done) return;
    const value = map.get(oldest.value)!;
    map.delete(oldest.value);
    onEvict?.(value);
  }
}
