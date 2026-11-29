import React from 'react';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as NativeSplash from 'expo-splash-screen';
import { StorageGate } from './StorageGate';

// ── Nothing mounts until the phone's storage can be read ──────────────────────
//
// iOS keeps an app's files and keychain locked until the phone is first unlocked
// after a restart, and may start the app before that. Every provider below reads
// its state when it mounts and would take a failed read for "nothing stored":
// the default edition, no picks, signed out. So the gate mounts them only once
// both the stored data and the keychain can be read, and keeps the splash up
// meanwhile, saying what it waits for.
//
// Dimensions:
//   - stored data (AsyncStorage): readable / not yet;
//   - keychain (SecureStore): readable / not yet;
//   - the app when a read fails: in the background (the phone may be locked) /
//     active (the phone is unlocked: the storage itself fails).

jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(async () => undefined),
  preventAutoHideAsync: jest.fn(async () => undefined),
}));

const getAllKeys = AsyncStorage.getAllKeys as jest.MockedFunction<typeof AsyncStorage.getAllKeys>;
const getItemAsync = SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>;
const hideAsync = NativeSplash.hideAsync as jest.MockedFunction<typeof NativeSplash.hideAsync>;

let appStateListener: ((state: AppStateStatus) => void) | null = null;

function setAppState(state: AppStateStatus): void {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
}

beforeEach(() => {
  setAppState('background');
  appStateListener = null;
  hideAsync.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: () => { appStateListener = null; } };
  });
});

// Every case ends with its reads answered: the waiting state is module state
// (store/storageReadable), so a read still retrying would carry it into the next.
afterEach(async () => {
  await act(async () => { appStateListener?.('active'); await flush(); });
  jest.restoreAllMocks();
});

const flush = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

async function mount(): Promise<void> {
  await render(<StorageGate><Text>app</Text></StorageGate>);
  await act(async () => { await flush(); });
}

it('mounts the app when both stores can be read', async () => {
  await mount();

  expect(screen.getByText('app')).toBeTruthy();
});

it('keeps the app unmounted while the stored data cannot be read', async () => {
  getAllKeys.mockRejectedValueOnce(new Error('Could not open the existing manifest'));

  await mount();

  expect(screen.queryByText('app')).toBeNull();
  expect(screen.getByText('Waiting for phone unlock')).toBeTruthy();
});

it('keeps the app unmounted while the keychain cannot be read', async () => {
  getItemAsync.mockRejectedValueOnce(new Error('User interaction is not allowed.'));

  await mount();

  expect(screen.queryByText('app')).toBeNull();
  expect(screen.getByText('Waiting for phone unlock')).toBeTruthy();
});

it('takes the native splash down while it waits, so the message shows', async () => {
  getAllKeys.mockRejectedValueOnce(new Error('Could not open the existing manifest'));

  await mount();

  expect(hideAsync).toHaveBeenCalled();
});

it('leaves the native splash to the startup gate when nothing waits', async () => {
  await mount();

  expect(hideAsync).not.toHaveBeenCalled();
});

it('mounts the app once the phone is unlocked and the stores can be read', async () => {
  getAllKeys.mockRejectedValueOnce(new Error('Could not open the existing manifest'));
  await mount();

  setAppState('active');
  await act(async () => { appStateListener?.('active'); await flush(); });

  expect(screen.getByText('app')).toBeTruthy();
});

it('says the data cannot be read when it fails while the app is active', async () => {
  setAppState('active');
  getAllKeys.mockRejectedValueOnce(new Error('Could not open the existing manifest'));

  await mount();

  expect(screen.queryByText('app')).toBeNull();
  expect(screen.getByText('Cannot read app data, retrying')).toBeTruthy();
});
