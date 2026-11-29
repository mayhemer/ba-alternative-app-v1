import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppProvider, useAppState } from './AppContext';
import { STORAGE_RETRY_MS } from './storageReadable';

// ── The selected edition at launch ────────────────────────────────────────────
//
// Dimensions:
//   - storage: holds an edition / holds none (fresh install) / cannot be read yet
//     (the phone not unlocked since a restart), then can.
// The edition is unresolved (null) until it has been read: StartupGate keeps the
// splash up meanwhile. A read that fails never falls back to the default edition,
// and the unread edition is never written over.

const KEY = 'app:selectedSlug';
const getItem = AsyncStorage.getItem as jest.MockedFunction<typeof AsyncStorage.getItem>;
const setItem = AsyncStorage.setItem as jest.MockedFunction<typeof AsyncStorage.setItem>;

function ShowSlug() {
  const { selectedSlug } = useAppState();
  return <Text testID="slug">{selectedSlug ?? 'unresolved'}</Text>;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
  });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  setItem.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

it('starts on the stored edition', async () => {
  await AsyncStorage.setItem(KEY, 'ba2026');

  await render(<AppProvider><ShowSlug /></AppProvider>);
  await settle();

  expect(screen.getByTestId('slug')).toHaveTextContent('ba2026');
});

it('starts on the default edition when none is stored', async () => {
  await render(<AppProvider><ShowSlug /></AppProvider>);
  await settle();

  expect(screen.getByTestId('slug')).toHaveTextContent('ba2027');
});

it('stays unresolved while storage cannot be read, then starts on the stored edition', async () => {
  jest.useFakeTimers();
  await AsyncStorage.setItem(KEY, 'ba2026');
  setItem.mockClear();
  getItem.mockRejectedValueOnce(new Error('Could not open the existing manifest'));

  await render(<AppProvider><ShowSlug /></AppProvider>);
  await settle();

  expect(screen.getByTestId('slug')).toHaveTextContent('unresolved');
  expect(setItem).not.toHaveBeenCalled();

  await act(async () => { jest.advanceTimersByTime(STORAGE_RETRY_MS); });
  await settle();

  expect(screen.getByTestId('slug')).toHaveTextContent('ba2026');
  expect(await AsyncStorage.getItem(KEY)).toBe('ba2026');
});
