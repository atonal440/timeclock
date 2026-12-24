import { useState, useEffect } from 'react';
import { changedElsewhere, loadData, saveData, storageKey } from '../utils/storage';

/** useState mirrored to localStorage, and kept in step with other open tabs. */
export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((val: T) => T)) => void] {
  const [initial] = useState(initialValue);
  const [storedValue, setStoredValue] = useState<T>(() => loadData(key, initial));

  useEffect(() => { saveData(key, storedValue); }, [key, storedValue]);

  useEffect(() => {
    const refresh = () => { if (changedElsewhere(key)) setStoredValue(loadData(key, initial)); };
    const onStorage = (e: StorageEvent) => { if (e.key === storageKey(key)) refresh(); };
    // A suspended tab (common on phones) can miss storage events.
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, initial]);

  return [storedValue, setStoredValue];
}
