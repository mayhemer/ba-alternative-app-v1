import React, { useCallback, useEffect, useState } from 'react';
import * as NativeSplash from 'expo-splash-screen';
import { useAppContext } from './AppContext';
import { SplashScreen } from '../screens/splash/SplashScreen';
import { startSync, stop as stopSync } from '../sync/backgroundSyncService';
import { hydrateLocalState } from './uiStatePersistence';
import { readWhenStorageReadable } from './storageReadable';
import { loadFonts } from '../styling/fonts';
import { perfMark, perfMarksEnabled } from '../utils/perfMarks';
import { installTimeMode } from '../instrumentation/timeMode';
import { applyE2eTestSeedFromLaunch } from '../instrumentation/e2eTestSeeds';


// ── Startup umbrella ──────────────────────────────────────────────────────────
//
// Single owner of the boot lifecycle. After the slug resolves it runs external
// data load, local-state hydration and font loading concurrently; one
// Promise.all resolution flips the splash → full UI:
//
//   storage readable (store/StorageGate, above the providers)
//   → resolve slug → install the time mode
//                  → (load external data ∥ E2E seed, hydrate local state ∥ load fonts)
//                  → all done → lift splash, render full UI
//                  → (logged in) server interest sync
//
// A storage read that fails at any step is read again until it succeeds, never
// replaced by a default (store/storageReadable); the splash says what it waits
// for meanwhile.
//
// Fonts are waited for so that nothing is drawn before its font is in — no text
// in the fallback face, no icon that renders empty and then re-renders (see
// styling/fonts).
//
// Replaces the previous RootGate, which blocked the splash only on the external
// load and let providers hydrate local state late (causing the restore races).
//
// "External data load" resolves from whichever source produces data first — the
// persisted cache or the network — so this gate no longer implies a round trip.

export function StartupGate({ children }: { children: React.ReactNode }) {
  const { state } = useAppContext();
  const { selectedSlug } = state;

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hand over from the native splash once this gate has painted — normally its own
  // loading screen, or the app itself when a persisted cache makes startup instant.
  // Deliberately not keyed on `ready`: the handover has to happen either way, and a
  // gate that finishes in one frame would otherwise leave the native splash up
  // forever. One frame of delay so the handover lands on painted content.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      NativeSplash.hideAsync().catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // The first frame painted with the app rather than the splash, for the device
  // perf runner: `am start -W` only reports the first frame, which is the
  // splash. Logged a frame after `ready` flips so the timestamp is paint, not
  // the state change.
  useEffect(() => {
    if (!perfMarksEnabled() || !ready) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      perfMark('startup:ready');
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  const runStartup = useCallback((slug: string): void => {
    setReady(false);
    setError(null);

    // The build's time mode, for this edition, before anything reads the clock:
    // the sync's first poll interval, then every screen.
    installTimeMode(slug);

    const externalLoad = new Promise<void>((resolve, reject) => {
      startSync(slug, {
        // Cache-reading consumers are notified by cacheService itself, so this
        // only has to release the gate.
        onFirstLoadSuccess: () => { resolve(); },
        onFirstLoadError: (err) => { reject(err); },
      });
    });

    // An E2E launch's seeded picks go in before local state reads them. Local
    // state that cannot be read yet (the phone not unlocked since a restart) is
    // read again until it can, with the splash up and saying so: opening on
    // defaults would show the app empty and write them over the real data.
    const localState = applyE2eTestSeedFromLaunch(slug)
      .then(() => readWhenStorageReadable(() => hydrateLocalState(slug)));

    Promise.all([externalLoad, localState, loadFonts()])
      .then(() => { setReady(true); })
      .catch((err) => { setError(err instanceof Error ? err.message : String(err)); });
  }, []);

  // (Re-)run startup whenever the slug changes. Held until the slug resolves
  // (null) so we boot once under the correct slug.
  useEffect(() => {
    if (selectedSlug === null) {
      return;
    }
    runStartup(selectedSlug);
    return () => stopSync();
  }, [selectedSlug, runStartup]);

  const handleRetry = useCallback((): void => {
    if (selectedSlug !== null) {
      runStartup(selectedSlug);
    }
  }, [selectedSlug, runStartup]);

  if (!ready || error !== null) {
    return <SplashScreen error={error} onRetry={handleRetry} />;
  }

  return <>{children}</>;
}
