import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { LensProvider, useLens } from './LensContext';
import { getUiState, setLensScope } from '../../store/uiStatePersistence';
import type { LensScope } from '../../lib/interestUtils';

// ── The lens at startup ───────────────────────────────────────────────────────
//
// StartupGate loads the remembered scope with the rest of the UI state, before
// the providers mount. The lens must start from it, not catch up in an effect:
// catching up re-rendered every list and timeline after their first paint, and
// the back history recorded the late change as a move the user made.

// The edition the app is on, and its friends as StartupGate loaded them.
jest.mock('../../store/AppContext', () => ({
  useSelectedSlug: () => 'ba2025',
}));
const mockLoadedFriends = jest.fn((_slug: string): { token: string }[] => []);
jest.mock('../../cache/socialCache', () => ({
  ...jest.requireActual('../../cache/socialCache'),
  getLoadedFriends: (slug: string) => mockLoadedFriends(slug),
}));

let setScope: (scope: LensScope) => void;

function Probe() {
  const lens = useLens();
  setScope = lens.setScope;
  return <Text>{lens.scope.kind}</Text>;
}

afterEach(() => {
  setLensScope({ kind: 'all' });
});

it('starts from the remembered scope, on the very first render', async () => {
  // What StartupGate's hydration leaves in the snapshot.
  setLensScope({ kind: 'me', level: null });

  await render(<LensProvider><Probe /></LensProvider>);

  expect(screen.getByText('me')).toBeTruthy();
});

it('remembers a scope the user picks', async () => {
  await render(<LensProvider><Probe /></LensProvider>);

  await act(async () => { setScope({ kind: 'me', level: 'will_go' }); });

  expect(getUiState('lensScope')).toEqual({ kind: 'me', level: 'will_go' });
});

it('does not remember a friend\'s scope', async () => {
  await render(<LensProvider><Probe /></LensProvider>);

  await act(async () => { setScope({ kind: 'friend', token: 't1', level: null }); });

  expect(screen.getByText('friend')).toBeTruthy();
  expect(getUiState('lensScope')).toEqual({ kind: 'all' });
});

// ── Across a remount of the app ───────────────────────────────────────────────
//
// An edition or language switch mounts the app again from scratch, this
// provider included, and a friend's scope is never remembered. The scope in
// effect at unmount carries over to the next provider: a friend's only while
// that friend is in the edition it mounts in (a share link switching to the
// friend's edition; a language switch), else the remembered scope.
//
// Dimensions: the scope at unmount (a friend's; own); the friend in the
// edition mounted next (there; not there).

async function remountAfter(scope: LensScope): Promise<void> {
  const view = await render(<LensProvider><Probe /></LensProvider>);
  await act(async () => { setScope(scope); });
  await act(async () => { await view.unmount(); });
  await render(<LensProvider><Probe /></LensProvider>);
}

it('keeps a friend\'s scope across a remount when the friend is in this edition', async () => {
  mockLoadedFriends.mockImplementation((slug) => (slug === 'ba2025' ? [{ token: 't1' }] : []));

  await remountAfter({ kind: 'friend', token: 't1', level: 'will_go' });

  expect(screen.getByText('friend')).toBeTruthy();
  // Still not remembered for the next launch.
  expect(getUiState('lensScope')).toEqual({ kind: 'all' });
});

it('starts from the remembered scope when the friend is not in this edition', async () => {
  setLensScope({ kind: 'me', level: null });
  mockLoadedFriends.mockImplementation(() => [{ token: 'someone-else' }]);

  await remountAfter({ kind: 'friend', token: 't1', level: null });

  expect(screen.getByText('me')).toBeTruthy();
});

it('keeps an own scope across a remount', async () => {
  await remountAfter({ kind: 'me', level: 'will_go' });

  expect(screen.getByText('me')).toBeTruthy();
});
