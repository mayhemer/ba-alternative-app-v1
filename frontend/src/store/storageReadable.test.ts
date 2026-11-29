import { AppState, type AppStateStatus } from 'react-native';
import { STORAGE_RETRY_MS, getStorageWait, readWhenStorageReadable } from './storageReadable';

// ── A startup read waits until the phone's storage can be read ────────────────
//
// iOS keeps an app's files and keychain locked until the phone is first unlocked
// after a restart, and may start the app before that. A read that fails then is
// not "nothing stored": it is retried, and nothing falls back to a default.
//
// Dimensions:
//   - the read: succeeds at once / fails, then succeeds / keeps failing;
//   - what retries it: the retry timer / the app becoming active;
//   - the app's state when the read fails: in the background (the phone may be
//     locked) / active (the phone is unlocked, so the storage itself fails).

let appStateListener: ((state: AppStateStatus) => void) | null = null;

function setAppState(state: AppStateStatus): void {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
}

beforeEach(() => {
  jest.useFakeTimers();
  setAppState('background');
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: () => { appStateListener = null; } };
  });
});

// Every case ends with its reads answered: the waiting state is module state, so
// a read still retrying would carry it into the next case.
afterEach(async () => {
  for (let i = 0; i < 30; i += 1) {
    jest.advanceTimersByTime(STORAGE_RETRY_MS);
    await settle();
  }
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// A read that fails `failures` times, then answers `value`.
function failingRead<T>(failures: number, value: T): jest.Mock<Promise<T>, []> {
  let left = failures;
  return jest.fn(async () => {
    if (left > 0) {
      left -= 1;
      throw new Error('Could not open the existing manifest, perhaps data protection is enabled?');
    }
    return value;
  });
}

// Lets the read's promise chain settle while timers are faked.
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
}

describe('a read that succeeds', () => {
  it('answers its value at once, without waiting', async () => {
    const read = failingRead(0, 'ba2026');

    await expect(readWhenStorageReadable(read)).resolves.toBe('ba2026');

    expect(read).toHaveBeenCalledTimes(1);
    expect(getStorageWait()).toBeNull();
  });
});

describe('a read that fails', () => {
  it('is tried again after the retry interval, and answers the value it then reads', async () => {
    const read = failingRead(2, 'ba2026');
    let answer: string | undefined;
    void readWhenStorageReadable(read).then((value) => { answer = value; });
    await settle();
    expect(read).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(STORAGE_RETRY_MS - 1);
    await settle();
    expect(read).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect(answer).toBeUndefined();

    jest.advanceTimersByTime(STORAGE_RETRY_MS);
    await settle();
    expect(read).toHaveBeenCalledTimes(3);
    expect(answer).toBe('ba2026');
  });

  it('never answers a fallback while it keeps failing', async () => {
    // Fails more often than this case retries, and less than the cleanup drains.
    const read = failingRead(25, 'ba2026');
    let settled = false;
    void readWhenStorageReadable(read).then(() => { settled = true; }, () => { settled = true; });
    await settle();

    for (let i = 0; i < 20; i += 1) {
      jest.advanceTimersByTime(STORAGE_RETRY_MS);
      await settle();
    }

    expect(read).toHaveBeenCalledTimes(21);
    expect(settled).toBe(false);
  });

  it('is tried again at once when the app becomes active', async () => {
    const read = failingRead(1, 'ba2026');
    let answer: string | undefined;
    void readWhenStorageReadable(read).then((value) => { answer = value; });
    await settle();

    setAppState('active');
    appStateListener?.('active');
    await settle();

    expect(read).toHaveBeenCalledTimes(2);
    expect(answer).toBe('ba2026');
  });
});

describe('what the splash says while a read waits', () => {
  it('waits for the phone to be unlocked when the read failed in the background', async () => {
    void readWhenStorageReadable(failingRead(1, 'x'));
    await settle();

    expect(getStorageWait()).toBe('locked');
  });

  it('says the data cannot be read when the read failed while the app was active', async () => {
    setAppState('active');
    void readWhenStorageReadable(failingRead(1, 'x'));
    await settle();

    expect(getStorageWait()).toBe('unreadable');
  });

  it('stops waiting once every failing read has succeeded', async () => {
    void readWhenStorageReadable(failingRead(1, 'a'));
    void readWhenStorageReadable(failingRead(2, 'b'));
    await settle();
    expect(getStorageWait()).toBe('locked');

    jest.advanceTimersByTime(STORAGE_RETRY_MS);
    await settle();
    expect(getStorageWait()).toBe('locked');

    jest.advanceTimersByTime(STORAGE_RETRY_MS);
    await settle();
    expect(getStorageWait()).toBeNull();
  });
});
