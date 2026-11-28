import React from 'react';
import { act, render } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { useShareLinkHandler } from './useShareLinkHandler';
import { navigationRef } from './navigationRef';
import { forgetLaunchLinkHandOuts } from './incomingLinks';

// ── An add-friend share link opens the friend's schedule ──────────────────────
//
// Dimensions: how the link arrives (it launched the app; it came while running);
// a remount of AppShell, which an edition or language switch causes, after the
// link launched the app; the link (an add-friend one, or another one).

jest.mock('expo-linking', () => ({
  getInitialURL: jest.fn(),
  addEventListener: jest.fn(),
}));

jest.mock('./navigationRef', () => ({
  navigationRef: { isReady: jest.fn(), navigate: jest.fn() },
}));

const mockOpenSharedSchedule = jest.fn();
jest.mock('../features/social/useOpenSharedSchedule', () => ({
  useOpenSharedSchedule: () => mockOpenSharedSchedule,
}));

const mockFeedback = jest.fn();
jest.mock('../shell/ScreenUIContext', () => ({
  useFeedback: () => mockFeedback,
}));

const linking = Linking as jest.Mocked<typeof Linking>;
const nav = navigationRef as unknown as { isReady: jest.Mock; navigate: jest.Mock };

/** Share tokens are 48 lowercase hex characters (adapters/baShareApiAdapter). */
const TOKEN = 'a'.repeat(48);
const OTHER_TOKEN = 'b'.repeat(48);
const FRIEND_LINK = `ba://add-friend/${TOKEN}`;
const OTHER_FRIEND_LINK = `ba://add-friend/${OTHER_TOKEN}`;

let urlListener: ((event: { url: string }) => void) | null = null;

function Probe() {
  useShareLinkHandler();
  return null;
}

beforeEach(() => {
  forgetLaunchLinkHandOuts();
  urlListener = null;
  linking.getInitialURL.mockResolvedValue(null);
  linking.addEventListener.mockImplementation(((_type: string, listener: (event: { url: string }) => void) => {
    urlListener = listener;
    return { remove: jest.fn() };
  }) as unknown as typeof Linking.addEventListener);
  nav.isReady.mockReturnValue(true);
  mockOpenSharedSchedule.mockResolvedValue({ token: 't', slug: 'ba2025', label: 'Eva' });
});

async function mount(): Promise<ReturnType<typeof render>> {
  const view = await render(<Probe />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return view;
}

it('opens the friend\'s schedule when the link launched the app', async () => {
  linking.getInitialURL.mockResolvedValue(FRIEND_LINK);
  await mount();
  expect(mockOpenSharedSchedule).toHaveBeenCalledWith(TOKEN);
  expect(nav.navigate).toHaveBeenCalledWith('ArtistList');
});

it('does not open it again after a remount, as an edition switch causes', async () => {
  linking.getInitialURL.mockResolvedValue(FRIEND_LINK);
  const view = await mount();
  await act(async () => { await view.unmount(); });
  mockOpenSharedSchedule.mockClear();
  nav.navigate.mockClear();
  await mount();
  expect(mockOpenSharedSchedule).not.toHaveBeenCalled();
  expect(nav.navigate).not.toHaveBeenCalled();
});

it('still opens a link that comes while the app runs after the remount', async () => {
  linking.getInitialURL.mockResolvedValue(FRIEND_LINK);
  const view = await mount();
  await act(async () => { await view.unmount(); });
  mockOpenSharedSchedule.mockClear();
  await mount();
  await act(async () => { urlListener?.({ url: OTHER_FRIEND_LINK }); });
  expect(mockOpenSharedSchedule).toHaveBeenCalledWith(OTHER_TOKEN);
});

it('ignores other links', async () => {
  linking.getInitialURL.mockResolvedValue('ba://my-plan/now');
  await mount();
  await act(async () => { urlListener?.({ url: 'https://ba.janbambas.cz/' }); });
  expect(mockOpenSharedSchedule).not.toHaveBeenCalled();
});
