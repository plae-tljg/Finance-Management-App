import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { defaults, type Preferences, readPreferences } from './companion';

const key = '@finance/companion/v1';
const listeners = new Set<() => void>();
let state = { prefs: defaults, ready: false, storageError: false };
let loading = false;
let writing = Promise.resolve();

function publish(changes: Partial<typeof state>) {
  state = { ...state, ...changes };
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function snapshot() {
  return state;
}

// The tabs remain mounted while settings is on the stack. Both should see
// changes immediately, even when the device is still writing a previous edit.
function update(changes: Partial<Preferences>) {
  if (!state.ready) return;
  const prefs = { ...state.prefs, ...changes };
  publish({ prefs });
  writing = writing
    .then(() => AsyncStorage.setItem(key, JSON.stringify(prefs)))
    .then(() => { if (state.storageError) publish({ storageError: false }); })
    .catch(() => publish({ storageError: true }));
}

export function useCompanion() {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (loading || state.ready) return;
    loading = true;
    AsyncStorage.getItem(key)
      .then(raw => publish({ prefs: readPreferences(raw), ready: true }))
      .catch(() => publish({ ready: true, storageError: true }));
  }, []);
  return { ...current, update };
}
