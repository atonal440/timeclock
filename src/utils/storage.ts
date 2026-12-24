import { preview, isForked, fork } from './preview';

// Sets are stored as arrays (JSON can't serialize Set).
function serialize(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v instanceof Set ? Array.from(v) : v));
}

// The JSON this tab last read from or wrote to each key. Saving a value equal
// to it is a no-op, so useLocalStorage's write-back on mount neither forks a
// PR preview off the live data nor overwrites a newer value from another tab.
const known = new Map<string, string>();

/** Something went wrong with storage that the user needs to know about. */
export interface StorageProblem {
  /** `unsaved`: the latest changes aren't stored. `unreadable`: a stored value couldn't be parsed. */
  kind: 'unsaved' | 'unreadable';
  /** The unparseable text, for `unreadable`. */
  raw?: string;
}

const unsavedKeys = new Set<string>();
let unreadable: StorageProblem | null = null;
const UNSAVED: StorageProblem = { kind: 'unsaved' };
const listeners = new Set<() => void>();

export function getStorageProblem(): StorageProblem | null {
  return unsavedKeys.size ? UNSAVED : unreadable;
}

export function subscribeStorageProblem(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function markUnsaved(key: string, failed: boolean): void {
  if (unsavedKeys.has(key) === failed) return;
  if (failed) unsavedKeys.add(key); else unsavedKeys.delete(key);
  listeners.forEach(l => l());
}

/** The real localStorage key behind an app key (PR previews use their own copy). */
export function storageKey(key: string): string {
  return preview && isForked() ? preview.prefix + key : key;
}

export function loadData<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storageKey(key));
    const result = raw ? JSON.parse(raw) : fallback;
    known.set(key, serialize(result));
    return result;
  } catch {
    // Keep the damaged text: the next save replaces the original.
    if (raw) {
      unreadable = { kind: 'unreadable', raw };
      try {
        localStorage.setItem(`unreadable:${storageKey(key)}`, raw);
      } catch {
        // No room for a copy; it can still be downloaded from the banner.
      }
    }
    known.set(key, serialize(fallback));
    return fallback;
  }
}

/** Whether the stored value differs from what this tab last read or wrote. */
export function changedElsewhere(key: string): boolean {
  try {
    const raw = localStorage.getItem(storageKey(key));
    return raw !== null && raw !== known.get(key);
  } catch {
    return false;
  }
}

export function saveData<T>(key: string, value: T): void {
  const json = serialize(value);
  if (known.get(key) === json) {
    markUnsaved(key, false);
    return;
  }
  try {
    if (preview && !isForked()) fork();
    localStorage.setItem(storageKey(key), json);
    known.set(key, json);
    markUnsaved(key, false);
  } catch {
    // Storage full or unavailable: keep running on in-memory state.
    markUnsaved(key, true);
  }
}
