import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as NativeSplash from 'expo-splash-screen';
import { SplashScreen } from '../screens/splash/SplashScreen';
import { probeTokenStorage } from '../auth/tokenStorage';
import { readWhenStorageReadable, useStorageWait } from './storageReadable';

// ── Nothing mounts until the phone's storage can be read ──────────────────────
//
// iOS keeps an app's files and keychain locked until the phone is first unlocked
// after a restart, and may start the app before that (the lock-screen card's
// background refresh). Every provider below reads its state when it mounts: the
// edition (AppProvider), the session (AuthProvider), then everything StartupGate
// hydrates. Each of those reads also waits on its own (store/storageReadable),
// but this gate keeps them from starting at all until both stores answer, so the
// app is not assembled around half-read state.
//
// The probe reads the whole stored-data manifest (getAllKeys: AsyncStorage keeps
// every value under the same file protection) and the session's keychain entry.
// Once both have answered the gate never closes again.
//
// The native splash stays up while the probe answers at once, as it does on
// every normal launch; StartupGate takes it down. Only when a read has to wait is
// it taken down here, so the splash below can say what the app waits for.

const NOOP = (): void => undefined;

async function probeStorage(): Promise<void> {
  await AsyncStorage.getAllKeys();
  await probeTokenStorage();
}

export function StorageGate({ children }: { children: React.ReactNode }) {
  const [readable, setReadable] = useState(false);
  const wait = useStorageWait();

  useEffect(() => {
    let mounted = true;
    void readWhenStorageReadable(probeStorage).then(() => {
      if (mounted) {
        setReadable(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  const waiting = !readable && wait !== null;
  useEffect(() => {
    if (waiting) {
      NativeSplash.hideAsync().catch(() => undefined);
    }
  }, [waiting]);

  if (!readable) {
    return <SplashScreen error={null} onRetry={NOOP} />;
  }
  return <>{children}</>;
}
