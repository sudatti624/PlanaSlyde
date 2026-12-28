/** Snapshot history. Cheap because immutable documents share unchanged parts. */
export interface HistoryEntry<T> { label: string; state: T }

export interface History<T> {
  past: readonly HistoryEntry<T>[];
  present: T;
  future: readonly HistoryEntry<T>[];
  /** Identifies the last entry for merging, e.g. repeated slider input. */
  mergeKey: string | null;
}

export const HISTORY_LIMIT = 200;

export const createHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], mergeKey: null });

export function commit<T>(h: History<T>, label: string, next: T, mergeKey: string | null = null): History<T> {
  if (next === h.present) return h;
  if (mergeKey !== null && mergeKey === h.mergeKey && h.past.length > 0) return { ...h, present: next, future: [] };
  const past = [...h.past, { label, state: h.present }].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], mergeKey };
}

/** Ends the current merge group, so that the next change becomes its own entry. */
export const seal = <T>(h: History<T>): History<T> => (h.mergeKey === null ? h : { ...h, mergeKey: null });

export function undo<T>(h: History<T>): History<T> {
  const last = h.past.at(-1);
  if (!last) return h;
  return {
    past: h.past.slice(0, -1),
    present: last.state,
    future: [{ label: last.label, state: h.present }, ...h.future],
    mergeKey: null,
  };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...future] = h.future;
  if (!next) return h;
  return { past: [...h.past, { label: next.label, state: h.present }], present: next.state, future, mergeKey: null };
}
