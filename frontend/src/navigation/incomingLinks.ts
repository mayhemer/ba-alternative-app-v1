// The one place allowed to ask expo-linking for links (.eslintrc.json).
// eslint-disable-next-line no-restricted-imports
import * as Linking from 'expo-linking';

// ── Links coming into the app ─────────────────────────────────────────────────
//
// The one way the app's link handlers hear of links: the one that launched the
// app, and those arriving while it runs. Use it instead of expo-linking's
// getInitialURL and 'url' listener.
//
// Why: getInitialURL keeps returning the launch link for the whole life of the
// process. The handlers live in AppShell, and AppShell is mounted again from
// scratch whenever the festival edition changes (store/StartupGate shows its
// loading screen in place of the app) or the language does (App.tsx keys the
// content on it). A handler asking getInitialURL on mount, with a ref to
// remember what it did, then sees the launch link as new after every remount:
// the now card's opened My plan again after an edition switch in Settings.
//
// So which consumers have had the launch link is module state, which outlives
// any remount: each consumer gets it once per process. A subscription that ends
// before the link arrives does not count as having it, so the next one, as in
// StrictMode's mount–unmount–mount, still gets it.

/** Every handler of incoming links; each gets the launch link once. */
export type LinkConsumer = 'now-card' | 'share-link';

const handedLaunchLink = new Set<LinkConsumer>();

/**
 * Calls `handle` with the link that launched the app, if `consumer` has not had
 * it yet in this process, and with every link arriving while the subscription
 * lasts. Returns the unsubscribe.
 */
export function subscribeToLinks(consumer: LinkConsumer, handle: (url: string) => void): () => void {
  let active = true;

  if (!handedLaunchLink.has(consumer)) {
    // eslint-disable-next-line no-restricted-syntax
    void Linking.getInitialURL().then((url) => {
      if (!active || handedLaunchLink.has(consumer)) {
        return;
      }
      handedLaunchLink.add(consumer);
      if (url !== null) {
        handle(url);
      }
    });
  }

  // eslint-disable-next-line no-restricted-syntax
  const sub = Linking.addEventListener('url', (event) => { handle(event.url); });
  return () => {
    active = false;
    sub.remove();
  };
}

/** Tests only: forgets who has had the launch link, as a fresh process would. */
export function forgetLaunchLinkHandOuts(): void {
  handedLaunchLink.clear();
}
