import React from 'react';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StartupGate } from './StartupGate';
import { startSync, stop } from '../sync/backgroundSyncService';
import { hydrateLocalState } from './uiStatePersistence';
import { loadFonts } from '../styling/fonts';
import { installTimeMode } from '../instrumentation/timeMode';
import { applyE2eTestSeedFromLaunch } from '../instrumentation/e2eTestSeeds';

// ── Jest mocks ────────────────────────────────────────────────────────────────
// The gate's whole job is sequencing, so everything it sequences is replaced and
// the test drives the timing by hand. `mock`-prefixed names are the only ones
// jest.mock factories may close over, since they are hoisted above this file.

let mockSelectedSlug: string | null = 'ba2025';

jest.mock('./AppContext', () => ({
  useAppContext: () => ({ state: { selectedSlug: mockSelectedSlug } }),
}));

jest.mock('../sync/backgroundSyncService', () => ({
  startSync: jest.fn(),
  stop: jest.fn(),
}));

jest.mock('./uiStatePersistence', () => ({
  hydrateLocalState: jest.fn(),
}));

jest.mock('../styling/fonts', () => ({
  loadFonts: jest.fn(),
}));

jest.mock('../instrumentation/timeMode', () => ({
  installTimeMode: jest.fn(),
}));

jest.mock('../instrumentation/e2eTestSeeds', () => ({
  applyE2eTestSeedFromLaunch: jest.fn(),
}));

jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(async () => undefined),
  preventAutoHideAsync: jest.fn(async () => undefined),
}));

jest.mock('../screens/splash/SplashScreen', () => {
  const { Text: RNText } = jest.requireActual('react-native');
  const ReactActual = jest.requireActual('react');
  return {
    SplashScreen: ({ error, onRetry }: { error: string | null; onRetry: () => void }) =>
      ReactActual.createElement(
        RNText,
        { onPress: onRetry, testID: 'splash' },
        error === null ? 'loading' : `error:${error}`,
      ),
  };
});

const mockStartSync = startSync as jest.MockedFunction<typeof startSync>;
const mockStop = stop as jest.MockedFunction<typeof stop>;
const mockHydrate = hydrateLocalState as jest.MockedFunction<typeof hydrateLocalState>;
const mockLoadFonts = loadFonts as jest.MockedFunction<typeof loadFonts>;
const mockInstallTimeMode = installTimeMode as jest.MockedFunction<typeof installTimeMode>;
const mockApplyE2eTestSeedFromLaunch = applyE2eTestSeedFromLaunch as jest.MockedFunction<typeof applyE2eTestSeedFromLaunch>;

// ── Helpers ───────────────────────────────────────────────────────────────────

function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

// The callbacks the gate handed to startSync on its most recent run.
function latestCallbacks() {
  return mockStartSync.mock.calls.at(-1)![1];
}

const flush = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function Child() {
  return <Text>app</Text>;
}

async function mount() {
  await render(<StartupGate><Child /></StartupGate>);
}

beforeEach(() => {
  mockSelectedSlug = 'ba2025';
  mockHydrate.mockResolvedValue(undefined);
  mockLoadFonts.mockResolvedValue(undefined);
  mockStartSync.mockImplementation(() => undefined);
  mockApplyE2eTestSeedFromLaunch.mockResolvedValue(undefined);
});

// ── Gating ────────────────────────────────────────────────────────────────────

describe('the startup gate', () => {
  it('holds the splash until both data halves finish', async () => {
    const local = deferred();
    mockHydrate.mockReturnValue(local.promise);

    await mount();
    expect(screen.getByTestId('splash')).toBeTruthy();

    // External data is in, local state is not: still not ready.
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });
    expect(screen.queryByText('app')).toBeNull();

    await act(async () => { local.resolve(); await flush(); });
    expect(screen.getByText('app')).toBeTruthy();
  });

  it('holds the splash until the fonts are loaded', async () => {
    const fonts = deferred();
    mockLoadFonts.mockReturnValue(fonts.promise);

    await mount();
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });

    // Data and local state are in; drawing now would put the text in the
    // fallback face and every icon in as an empty glyph.
    expect(screen.queryByText('app')).toBeNull();

    await act(async () => { fonts.resolve(); await flush(); });
    expect(screen.getByText('app')).toBeTruthy();
  });

  it('holds the splash when only local state is ready', async () => {
    await mount();

    // hydrateLocalState resolved on its own; the network half has not reported.
    await act(async () => { await flush(); });

    expect(screen.queryByText('app')).toBeNull();
  });

  it('starts the sync for the resolved slug', async () => {
    await mount();

    expect(mockStartSync).toHaveBeenCalledTimes(1);
    expect(mockStartSync.mock.calls[0][0]).toBe('ba2025');
  });

  it('waits for the slug before booting anything', async () => {
    mockSelectedSlug = null;

    await mount();

    // Booting under a null slug would read an empty cache and cache the result.
    expect(mockStartSync).not.toHaveBeenCalled();
    expect(screen.getByTestId('splash')).toBeTruthy();
  });
});

// ── Failure and retry ─────────────────────────────────────────────────────────

describe('when the first load fails', () => {
  it('shows the error instead of the app', async () => {
    await mount();

    await act(async () => {
      latestCallbacks().onFirstLoadError(new Error('offline'));
      await flush();
    });

    expect(screen.getByText('error:offline')).toBeTruthy();
  });

  it('retries from the beginning', async () => {
    await mount();
    await act(async () => {
      latestCallbacks().onFirstLoadError(new Error('offline'));
      await flush();
    });

    await act(async () => { fireEvent.press(screen.getByTestId('splash')); await flush(); });

    expect(mockStartSync).toHaveBeenCalledTimes(2);
  });

  it('opens the app when the retry succeeds', async () => {
    await mount();
    await act(async () => {
      latestCallbacks().onFirstLoadError(new Error('offline'));
      await flush();
    });
    await act(async () => { fireEvent.press(screen.getByTestId('splash')); await flush(); });

    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });

    expect(screen.getByText('app')).toBeTruthy();
  });
});

// ── Lifecycle ─────────────────────────────────────────────────────────────────

describe('lifecycle', () => {
  it('stops the sync when it goes away', async () => {
    const view = await render(<StartupGate><Child /></StartupGate>);
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });

    await view.unmount();

    // Leaving a poll timer behind would keep hitting the API for an app that is
    // no longer on screen.
    expect(mockStop).toHaveBeenCalled();
  });
});

// ── Time mode and E2E seed ────────────────────────────────────────────────────
//
// Both act before anything reads them: the clock before the sync's first poll
// interval and any screen, the seed before local state reads the stored picks.

describe('time mode and E2E seed', () => {
  it('installs the time mode for the slug before the sync starts', async () => {
    await mount();

    expect(mockInstallTimeMode).toHaveBeenCalledWith('ba2025');
    expect(mockInstallTimeMode.mock.invocationCallOrder[0]).toBeLessThan(mockStartSync.mock.invocationCallOrder[0]);
  });

  it('stores a launch seed before local state is read', async () => {
    const seed = deferred();
    mockApplyE2eTestSeedFromLaunch.mockReturnValue(seed.promise);

    await mount();
    await act(async () => { await flush(); });
    expect(mockApplyE2eTestSeedFromLaunch).toHaveBeenCalledWith('ba2025');
    expect(mockHydrate).not.toHaveBeenCalled();

    await act(async () => { seed.resolve(); await flush(); });
    expect(mockHydrate).toHaveBeenCalledWith('ba2025');
  });

  it('stops on the error screen when the launch seed fails', async () => {
    mockApplyE2eTestSeedFromLaunch.mockRejectedValue(new Error('no E2E seed "returning-usr"'));

    await mount();
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });

    expect(screen.getByText('error:no E2E seed "returning-usr"')).toBeTruthy();
  });
});

// ── Local state that cannot be read yet ───────────────────────────────────────
//
// iOS may start the app before the phone is unlocked after a restart, when its
// storage cannot be read. That is not "nothing stored": the splash stays up and
// local state is read again, rather than opening the app on defaults.

describe('when local state cannot be read yet', () => {
  let appStateListener: ((state: AppStateStatus) => void) | null = null;

  beforeEach(() => {
    appStateListener = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener as (state: AppStateStatus) => void;
      return { remove: () => { appStateListener = null; } };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('holds the splash instead of showing an error or the app', async () => {
    mockHydrate.mockRejectedValueOnce(new Error('storage unavailable'));

    await mount();
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });

    expect(screen.queryByText('app')).toBeNull();
    expect(screen.getByText('loading')).toBeTruthy();
  });

  it('reads local state again and opens the app once it can be read', async () => {
    mockHydrate.mockRejectedValueOnce(new Error('storage unavailable'));

    await mount();
    await act(async () => { latestCallbacks().onFirstLoadSuccess(); await flush(); });
    await act(async () => { appStateListener?.('active'); await flush(); });

    expect(mockHydrate).toHaveBeenCalledTimes(2);
    expect(screen.getByText('app')).toBeTruthy();
  });
});
