import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

// ── A startup read waits until the phone's storage can be read ────────────────
//
// iOS keeps an app's files and keychain locked until the phone is first unlocked
// after a restart (and the keychain whenever the phone is locked), and it may
// start the app before that: for the lock-screen card's background refresh, for
// example. A read that fails then is not "nothing stored". Taking it for that
// opened the app on the default edition with no picks and signed out, and the
// next write would have put those defaults over the real data.
//
// So every read of the user's state at startup goes through
// `readWhenStorageReadable`: a failed read is tried again — every
// STORAGE_RETRY_MS, and at once when the app becomes active — and never answers
// a fallback. The splash meanwhile says what it waits for (`useStorageWait`):
//   - 'locked': the read failed while the app was not active, so the phone may
//     be locked;
//   - 'unreadable': it failed while the app was active, so the phone is
//     unlocked and the storage itself fails. Still retried: nothing is safe to
//     write over data that could not be read.
//
// A value that was read but cannot be parsed is the caller's business (each
// store falls back for it); only the storage failing is retried here.

export const STORAGE_RETRY_MS = 1000;

export type StorageWait = 'locked' | 'unreadable' | null;

let failingReads = 0;
let lastFailureWhileActive = false;
let wait: StorageWait = null;
const listeners = new Set<() => void>();

function updateWait(): void {
  let next: StorageWait = null;
  if (failingReads > 0) {
    next = lastFailureWhileActive ? 'unreadable' : 'locked';
  }
  if (next === wait) {
    return;
  }
  wait = next;
  listeners.forEach((listener) => { listener(); });
}

// Resolves on the next retry: the interval elapsing or the app becoming active,
// whichever comes first. The phone being unlocked makes the app active only when
// the user opens it, so the interval covers an unlock with the app still behind.
function nextRetry(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      subscription.remove();
      resolve();
    };
    const timer = setTimeout(finish, STORAGE_RETRY_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        finish();
      }
    });
  });
}

/** Reads with `read`, trying again until the storage lets it; never a fallback. */
export async function readWhenStorageReadable<T>(read: () => Promise<T>): Promise<T> {
  let failed = false;
  try {
    for (;;) {
      try {
        return await read();
      } catch (err: unknown) {
        if (__DEV__) { console.warn('[storage] not readable yet, retrying', err); }
        if (!failed) {
          failed = true;
          failingReads += 1;
        }
        lastFailureWhileActive = AppState.currentState === 'active';
        updateWait();
        await nextRetry();
      }
    }
  } finally {
    if (failed) {
      failingReads -= 1;
      updateWait();
    }
  }
}

/** What a startup read waits for, or null when none waits. */
export function getStorageWait(): StorageWait {
  return wait;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The splash's view of `getStorageWait`, re-rendering when it changes. */
export function useStorageWait(): StorageWait {
  return useSyncExternalStore(subscribe, getStorageWait, getStorageWait);
}
