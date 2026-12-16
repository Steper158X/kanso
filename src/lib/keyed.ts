import { computed, signal, untracked } from "nsh";

/** A value that belongs to one key: written with `set`, read by calling it. */
export type Keyed<T> = {
  (): T;
  /** Sets the value for the key current now (read untracked), or for `key`. */
  set(value: T, key?: unknown): void;
};

/**
 * A value that starts again from `initial(key)` whenever `key` changes, with no
 * effect writing it back: a write keeps its key, and a read shows it only while
 * that key is still the current one. For state reset by another value (a form
 * by the dialog it edits, a scroll offset by the line it scrolled from), which
 * an effect writing a signal would run the graph again for.
 *
 * Keys compare by identity: for one that must change even when its parts come
 * back the same, return a new object from a `computed`.
 */
export function keyed<K, T>(key: () => K, initial: (key: K) => T): Keyed<T> {
  const stored = signal<{ key: K; value: T } | null>(null);
  const read = computed(() => {
    const current = key();
    const entry = stored();
    return entry && entry.key === current ? entry.value : initial(current);
  });
  return Object.assign(() => read(), {
    set(value: T, ...rest: [key?: unknown]) {
      stored.set({ key: (rest.length ? rest[0] : untracked(key)) as K, value });
    },
  });
}
