import * as Linking from 'expo-linking';
import { forgetLaunchLinkHandOuts, subscribeToLinks } from './incomingLinks';

// ── Links coming into the app ─────────────────────────────────────────────────
//
// Dimensions: the launch link (one; none); the consumer (the same one again, as
// after an AppShell remount; another one); when a subscription ends (after the
// launch link arrived; before, as StrictMode's mount–unmount–mount does); links
// arriving while the app runs.

jest.mock('expo-linking', () => ({
  getInitialURL: jest.fn(),
  addEventListener: jest.fn(),
}));

const linking = Linking as jest.Mocked<typeof Linking>;
const CARD = 'ba://my-plan/now';
const FRIEND = 'ba://add-friend/0123';

let urlListeners: ((event: { url: string }) => void)[];
let removed: number;

function arrive(url: string): void {
  for (const listener of [...urlListeners]) {
    listener({ url });
  }
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  forgetLaunchLinkHandOuts();
  urlListeners = [];
  removed = 0;
  linking.getInitialURL.mockResolvedValue(CARD);
  linking.addEventListener.mockImplementation(((_type: string, listener: (event: { url: string }) => void) => {
    urlListeners.push(listener);
    return {
      remove: () => {
        removed += 1;
        urlListeners = urlListeners.filter((l) => l !== listener);
      },
    };
  }) as unknown as typeof Linking.addEventListener);
});

it('hands the launch link to a subscriber', async () => {
  const seen: string[] = [];
  subscribeToLinks('now-card', (url) => { seen.push(url); });
  await settle();
  expect(seen).toEqual([CARD]);
});

it('hands nothing when the app was not launched by a link', async () => {
  linking.getInitialURL.mockResolvedValue(null);
  const seen: string[] = [];
  subscribeToLinks('now-card', (url) => { seen.push(url); });
  await settle();
  expect(seen).toEqual([]);
});

it('does not hand the launch link to the same consumer again, as after a remount', async () => {
  const first: string[] = [];
  const stop = subscribeToLinks('now-card', (url) => { first.push(url); });
  await settle();
  stop();
  const second: string[] = [];
  subscribeToLinks('now-card', (url) => { second.push(url); });
  await settle();
  expect(first).toEqual([CARD]);
  expect(second).toEqual([]);
});

it('still hands the launch link to another consumer', async () => {
  linking.getInitialURL.mockResolvedValue(FRIEND);
  const card: string[] = [];
  const share: string[] = [];
  subscribeToLinks('now-card', (url) => { card.push(url); });
  await settle();
  subscribeToLinks('share-link', (url) => { share.push(url); });
  await settle();
  expect(card).toEqual([FRIEND]);
  expect(share).toEqual([FRIEND]);
});

it('keeps the launch link for the next subscription when one ends before it arrives', async () => {
  const first: string[] = [];
  const stop = subscribeToLinks('now-card', (url) => { first.push(url); });
  stop();
  const second: string[] = [];
  subscribeToLinks('now-card', (url) => { second.push(url); });
  await settle();
  expect(first).toEqual([]);
  expect(second).toEqual([CARD]);
});

it('hands links arriving while the app runs, after a remount too', async () => {
  linking.getInitialURL.mockResolvedValue(null);
  const first: string[] = [];
  const stop = subscribeToLinks('now-card', (url) => { first.push(url); });
  await settle();
  arrive(CARD);
  stop();
  const second: string[] = [];
  subscribeToLinks('now-card', (url) => { second.push(url); });
  await settle();
  arrive(FRIEND);
  expect(first).toEqual([CARD]);
  expect(second).toEqual([FRIEND]);
});

it('stops listening when the subscription ends', async () => {
  const seen: string[] = [];
  const stop = subscribeToLinks('now-card', (url) => { seen.push(url); });
  await settle();
  stop();
  arrive(FRIEND);
  expect(removed).toBe(1);
  expect(seen).toEqual([CARD]);
});
