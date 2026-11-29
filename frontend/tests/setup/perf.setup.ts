// ── Perf-suite setup ──────────────────────────────────────────────────────────
//
// Render scenarios mount real feature providers, but two of their dependencies
// are boundaries rather than subjects: the slug source (AppProvider resolves it
// asynchronously from storage, which has nothing to do with render counts) and
// the session. Both are replaced here so every perf test gets them, rather than
// repeating the mocks per file.

export const PERF_SLUG = 'ba2025';

jest.mock('../../src/store/AppContext', () => {
  const actual = jest.requireActual('../../src/store/AppContext');
  return {
    ...actual,
    useSelectedSlug: () => 'ba2025',
    useAppState: () => ({ selectedSlug: 'ba2025', isLoading: false, lastError: null }),
  };
});

// Reassure mounts and unmounts each scenario many times within one case. What
// a provider leaves for the app's next mount (utils/acrossRemount: the toast
// still up, the lens) would carry from one run into the next, and a scenario
// such as "lens to My picks" would start there already and measure nothing.
// Every run is a fresh mount: nothing carries over in this suite.
jest.mock('../../src/utils/acrossRemount', () => ({
  carryAcrossRemount: () => undefined,
  peekAcrossRemount: () => null,
  takeAcrossRemount: () => null,
  forgetAcrossRemount: () => undefined,
}));

// One auth value for the whole run, as the real provider memoises its own: new
// functions on every call would make each render of InterestProvider rebuild
// its callbacks and render their stable readers, which the app never does.
jest.mock('../../src/auth/AuthContext', () => {
  const auth = {
    isLoggedIn: false,
    isRestoringSession: false,
    userId: null,
    email: null,
    name: null,
    getAccessToken: async () => null,
    signIn: async () => undefined,
    signOut: async () => undefined,
  };
  return { useAuth: () => auth };
});
