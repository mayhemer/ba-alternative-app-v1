// ── State across a remount of the app ─────────────────────────────────────────
//
// An edition switch (store/StartupGate) and a language switch (App.tsx) mount
// the app again from scratch, every provider under them included. What a user
// was just shown or had set up for the moment, and is not stored for the next
// launch, would be lost with the old providers: the toast still up, a friend's
// lens. So a provider leaves it here as it unmounts, and the next one to mount
// takes it. Module state: it outlives the remount, not the process.
//
// No imports on purpose: the Jest setup resets it before every case
// (forgetAcrossRemount) without loading any app module ahead of a test's mocks.

const carried = new Map<string, unknown>();

/** Leaves `value` for the next mount under `key` (null: nothing). */
export function carryAcrossRemount(key: string, value: unknown): void {
  if (value === null) {
    carried.delete(key);
    return;
  }
  carried.set(key, value);
}

/** What was left under `key`, without taking it: safe to call while rendering. */
export function peekAcrossRemount<T>(key: string): T | null {
  return carried.has(key) ? (carried.get(key) as T) : null;
}

/** What was left under `key`, taken: the next mount does not get it again. */
export function takeAcrossRemount<T>(key: string): T | null {
  const value = peekAcrossRemount<T>(key);
  carried.delete(key);
  return value;
}

/** Tests only: nothing carried, as in a fresh process. */
export function forgetAcrossRemount(): void {
  carried.clear();
}
