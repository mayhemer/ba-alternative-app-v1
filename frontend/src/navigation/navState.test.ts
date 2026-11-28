import type { NavigationState } from '@react-navigation/native';
import { restoredNavState, sanitizeNavState, savedNavState } from './navState';

// ── Restoring the saved navigation state ──────────────────────────────────────
//
// The navigator's state is saved on every change and restored at launch. A
// release that renames or removes a screen (Conflicts → My plan) leaves older
// installs with a saved state naming a route that no longer exists; restoring it
// must fall back to the navigator's default instead of breaking navigation.

const ROUTES = ['MyPlan', 'ArtistList', 'Timeline', 'SupportTimeline', 'Settings'] as const;

function drawerState(names: string[], index: number): NavigationState {
  return {
    key: 'drawer',
    index,
    routeNames: names,
    routes: names.map((name) => ({ key: `${name}-key`, name })),
    type: 'drawer',
    stale: false,
    history: [],
  } as unknown as NavigationState;
}

it('keeps a state whose routes all still exist', () => {
  const state = drawerState(['ArtistList', 'Timeline', 'MyPlan'], 2);
  expect(sanitizeNavState(state, ROUTES)).toBe(state);
});

it('drops a state that names a route which no longer exists', () => {
  const state = drawerState(['ArtistList', 'Timeline', 'Conflicts'], 2);
  expect(sanitizeNavState(state, ROUTES)).toBeUndefined();
});

it('drops it even when the unknown route is not the active one', () => {
  const state = drawerState(['ArtistList', 'Conflicts'], 0);
  expect(sanitizeNavState(state, ROUTES)).toBeUndefined();
});

it('passes "nothing saved" through', () => {
  expect(sanitizeNavState(undefined, ROUTES)).toBeUndefined();
});

// ── Saved per edition ─────────────────────────────────────────────────────────
//
// The state is saved with the edition it was saved under. AppShell mounts again
// on a language switch and on an edition switch: the same edition restores the
// screen, another one starts on the navigator's default, the artist list.
//
// Dimensions: the edition saved with it (the selected one, another one, none:
// saved by a release before this); the routes (all known, one removed);
// nothing saved; what is stored is not a state at all.

/** As AppShell stores it: JSON, read back. */
function stored(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

it('restores a state saved under the selected edition', () => {
  const state = drawerState(['ArtistList', 'Settings'], 1);
  expect(restoredNavState(stored(savedNavState('ba2025', state)), 'ba2025', ROUTES)).toEqual(state);
});

it('starts on the default when the state was saved under another edition', () => {
  const state = drawerState(['ArtistList', 'Settings'], 1);
  expect(restoredNavState(stored(savedNavState('ba2025', state)), 'ba2024', ROUTES)).toBeUndefined();
});

it('restores a state saved before the edition was saved with it', () => {
  const state = drawerState(['ArtistList', 'Settings'], 1);
  expect(restoredNavState(stored(state), 'ba2024', ROUTES)).toEqual(state);
});

it('still drops a state of the selected edition naming a removed route', () => {
  const state = drawerState(['ArtistList', 'Conflicts'], 1);
  expect(restoredNavState(stored(savedNavState('ba2025', state)), 'ba2025', ROUTES)).toBeUndefined();
});

it('still drops an old state naming a removed route', () => {
  const state = drawerState(['ArtistList', 'Conflicts'], 1);
  expect(restoredNavState(stored(state), 'ba2025', ROUTES)).toBeUndefined();
});

it('starts on the default when nothing was saved', () => {
  expect(restoredNavState(null, 'ba2025', ROUTES)).toBeUndefined();
});

it('starts on the default when what was saved is not a state', () => {
  expect(restoredNavState(stored({ slug: 'ba2025' }), 'ba2025', ROUTES)).toBeUndefined();
  expect(restoredNavState(stored('Settings'), 'ba2025', ROUTES)).toBeUndefined();
});
