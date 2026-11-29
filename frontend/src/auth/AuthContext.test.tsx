import React from 'react';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { AuthProvider, useAuth } from './AuthContext';
import { loadTokens, saveTokens, type StoredTokens } from './tokenStorage';

// ── Restoring the session at launch ───────────────────────────────────────────
//
// Dimensions:
//   - the keychain: holds a session / holds none / cannot be read yet (the phone
//     not unlocked since a restart), then can.
// A keychain that cannot be read is not "signed out": the session stays being
// restored, and the stored tokens are kept, until it can be read.
//
// Rendered on the native presets only (.test.tsx), where tokens live in the
// keychain (SecureStore); the web keeps them in localStorage, which a locked
// phone does not affect.

const getItemAsync = SecureStore.getItemAsync as jest.MockedFunction<typeof SecureStore.getItemAsync>;

// Far ahead of the real clock, so the restore never needs a network refresh.
const TOKENS: StoredTokens = {
  accessToken: 'fake.access.token',
  idToken: 'fake.id.token',
  refreshToken: 'fake.refresh.token',
  expiresAt: Date.parse('2099-01-01T00:00:00Z'),
  userId: 'cognito-sub-1234',
  email: 'tester@example.com',
  name: 'Test Person',
};

let appStateListener: ((state: AppStateStatus) => void) | null = null;

beforeEach(() => {
  appStateListener = null;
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

function ShowSession() {
  const { isLoggedIn, isRestoringSession } = useAuth();
  let label = 'signed out';
  if (isRestoringSession) {
    label = 'restoring';
  } else if (isLoggedIn) {
    label = 'signed in';
  }
  return <Text testID="session">{label}</Text>;
}

const flush = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

async function mount(): Promise<void> {
  await render(<AuthProvider><ShowSession /></AuthProvider>);
  await act(async () => { await flush(); });
}

it('signs in from the stored session', async () => {
  await saveTokens(TOKENS);

  await mount();

  expect(screen.getByTestId('session')).toHaveTextContent('signed in');
});

it('is signed out when no session is stored', async () => {
  await mount();

  expect(screen.getByTestId('session')).toHaveTextContent('signed out');
});

it('keeps restoring, not signed out, while the keychain cannot be read', async () => {
  await saveTokens(TOKENS);
  getItemAsync.mockRejectedValueOnce(new Error('User interaction is not allowed.'));

  await mount();

  expect(screen.getByTestId('session')).toHaveTextContent('restoring');
  expect(await loadTokens()).toEqual(TOKENS);
});

it('signs in once the keychain can be read', async () => {
  await saveTokens(TOKENS);
  getItemAsync.mockRejectedValueOnce(new Error('User interaction is not allowed.'));
  await mount();

  await act(async () => { appStateListener?.('active'); await flush(); });

  expect(screen.getByTestId('session')).toHaveTextContent('signed in');
});
