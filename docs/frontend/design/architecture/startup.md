# Startup and UI state

## Startup Gate

`src/store/StartupGate.tsx` is the single owner of the boot lifecycle and replaces the earlier
`RootGate`:

```
storage readable (StorageGate) → resolve slug → install the time mode
             → (load external data ∥ E2E seed, then hydrate local state ∥ load fonts) → all done
             → lift splash, render full UI → (logged in) server interest sync
```

The time mode is installed first, so the sync's first poll interval and every screen read the clock
the build runs ([Clock and time modes](#clock-and-time-modes)); an E2E build's seed is stored before
local state reads the picks ([E2E test seeds](#e2e-test-seeds)). Both run again for the new edition on an
edition switch.

One `Promise.all([startSync(...), hydrateLocalState(slug)])` resolution flips splash → full UI.
`RootGate` blocked only on the external load and let providers hydrate local state late, which is
what caused the UI-state restore races. Because external load resolves from whichever source
produces data first — persisted cache or network — this gate no longer implies a round trip.

Provider order (`App.tsx`): `StorageGate → AppProvider → AuthProvider → StartupGate → AppContent`,
with the feature providers inside `AppContent` so they mount only once startup hydration has completed.

## Storage that cannot be read yet

iOS keeps an app's files locked until the phone is first unlocked after a restart, and its keychain
whenever the phone is locked, yet it may start the app before that: for the lock-screen card's
background refresh, a background fetch, or prewarming. A read that fails then is **not "nothing
stored"**. Taking it for that once opened the app on the default edition, with no picks and signed
out, after the phone had run flat overnight; the next pick would have replaced all the stored ones.
So:

- **iOS does not start React Native while protected data is unavailable**
  (`plugins/withUnlockedReactStart.js` replaces the generated `SceneDelegate`): it starts once iOS
  reports the data available, or when the scene comes to the foreground, whichever is first. The
  card's background refresh is native and needs no JS.
- **Every startup read of the user's state waits until it succeeds**
  (`store/storageReadable.ts`, `readWhenStorageReadable`): it is tried again every second and at once
  when the app becomes active, and never answers a fallback. This covers the selected edition
  (`AppProvider`), the session's keychain read (`AuthProvider`: the session stays "being restored",
  not signed out), `hydrateLocalState` (StartupGate, the language chosen in Settings included) and the
  saved screen (`AppShell`). A value that was read but cannot be parsed still falls back to its
  default; only storage failing waits.
- **Nothing mounts before both stores can be read**: `store/StorageGate.tsx`, above every provider,
  reads the stored-data manifest (`AsyncStorage.getAllKeys`) and the session's keychain entry
  (`probeTokenStorage`). While it waits, the splash says what for: *Waiting for phone unlock* when the
  read failed with the app in the background, *Cannot read app data, retrying* when it failed with
  the app active (the phone is unlocked, so the storage itself fails; still retried, since nothing is
  safe to write over data that could not be read). On a normal launch the probe answers at once and
  the native splash stays up until StartupGate takes it down.
- **Nothing is written before it has been read**: picks and notes are written whole per edition, so
  `setInterest`, `mergeServerInterests`, `setNote` and `mergeServerNotes` read an edition that is not
  loaded yet first, and reject without writing if they cannot; concurrent first writes share that
  read. `saveFriends` and `saveMyShare` refuse an edition never read. UI state
  (`uiStatePersistence`) drops its writes until its snapshot has been read.

---

## Clock and time modes

Everything that shows "now" reads `currentTimeMs()` (`src/utils/clock.ts`). A build's **time mode**
moves it; stored timestamps and ones compared with another clock read `realTimeMs()`, which no mode
moves: a pick's `updatedAt` (merged against the server's), a token's expiry (Cognito's), and the
lock-screen card's script. The phone draws and switches the card on its own, real clock, so
`NowCardSync` hands it the script moved by real time minus the app's time
(`nowCardScriptForSimulatedTime`): the festival's 14:00 set goes live on the card at the real 14:00 of
the same weekday, its printed times unchanged. Elapsed-time measures (the timeline's scroll-save
throttle) use `Date.now()` directly.

The time modes live in `src/instrumentation/` with the rest of the builds' test and simulation hooks
(see [overview.md](overview.md), *Where a file goes*). `timeMode.ts` reads the mode from
`EXPO_PUBLIC_TIME_MODE`, inlined at build time:

| Mode | Value | "Now" | Builds |
|---|---|---|---|
| native | unset, or `native` | the real clock; no launch argument can move it | `production`, `perf` (named, as it extends `preview`), web |
| live simulation | `live-simulation` | the same weekday and wall-clock time in the selected edition's festival week, Monday to Sunday (`liveSimulation.ts`); the real time until the edition's schedule is loaded | `development`, `preview`, `preview-perfinst`; locally `start:sim:ios`, `start:device:ios` (`development`) and `install:preview:ios` (`preview`) |
| controlled | `controlled` | a fixed instant (ISO, with its offset), standing still for the whole launch: the launch's `e2eNow` if it names one, else the build's `EXPO_PUBLIC_TIME_NOW`; the real clock with neither | `e2e-ios-sim`; any local build given both variables |

A value the build does not know, or an instant it cannot read, fails at startup rather than running
on the real clock. Controlled time stands still so a Maestro flow, or a developer looking at one
moment, sees the same screen however long it takes; what changes on a minute boundary is covered by
Jest (`useMinuteNow`, My plan's minute ticks). To look at a moment while developing:

```
EXPO_PUBLIC_TIME_MODE=controlled EXPO_PUBLIC_TIME_NOW=2025-08-06T14:10:00+02:00 npm run start:sim:ios
```

The local run scripts take their profile's env from `eas.json` (`scripts/with-profile-env.ts`), and a
variable set in the shell wins over the profile's, as here.

Launch arguments (`src/instrumentation/launchArguments.ts`): Maestro's `launchApp: arguments:`
reaches an iOS app as `-key value`, which iOS keeps in the app's user defaults for that launch only;
React Native's `Settings` reads them. iOS only, as nothing runs E2E on Android yet. Jest pins time
with `setCurrentTimeMs`, which overrides both clocks and any mode.

## E2E test seeds

`tests/fixtures/e2e/seeds.json` holds named sets of picks the E2E build stores at launch, so a
Maestro flow that tests what picks lead to (My plan, conflicts, the lens) starts from them instead of
starring each artist through search. Each pick names its artist by id and by its lineup name; a test
checks both against the edition's fixture.

Only a build whose `EXPO_PUBLIC_E2E_SEEDS` names that file carries it (`e2e-ios-sim`): Metro
resolves the app's import of `e2e-test-seeds` to it while bundling (`metro/e2eTestSeeds.js`), and
every other build gets `src/instrumentation/noE2eTestSeeds.json`, which holds `null`, so neither the
seeds nor the test data reach it. A misnamed file fails the bundle.

`applyE2eTestSeedFromLaunch` (`src/instrumentation/e2eTestSeeds.ts`) applies the seed a launch names
(`e2eSeed`), through `setInterest`, as a tap would. A build without seeds does not read the argument.
An install is seeded once (`e2e:seeded:<name>:<slug>` in AsyncStorage), so a later launch naming it
again keeps what the flow changed since; a name the file lacks fails startup.

---

## UI State Persistence

`src/store/uiStatePersistence.ts` is the single owner of persisted UI state — components call its
API, never AsyncStorage directly. In-memory snapshot updated synchronously, writes debounced
~300 ms.

| Key | Contents |
|---|---|
| `timeline:hiddenCategories` | `string[]` |
| `timeline:laneOrder` | per screenKey, categoryIds top first ([timeline.md](../timeline.md) *Stage and category order*) |
| `timeline:scrollPositions:v2` | per screenKey, per day |
| `timeline:selectedDayStart` | per screenKey |

Timeline scroll and selected day restore on launch. **Artist list scroll restore is not
implemented** — it was attempted and reverted; `SectionList` virtualization cannot reliably
restore a position without `getItemLayout`. A `FlatList` over a pre-flattened row array is the
proposed path if it is picked up again.

---

## Splash Screen

- Native splash is held at module scope in `App.tsx` (`preventAutoHideAsync`) so the BA image
  stays up while the JS bundle evaluates; `StartupGate` owns the handover once it has painted, and
  `StorageGate` takes it down only when a read has to wait, so its message shows.
- Shown while startup is in flight; activity spinner. Its line says *Loading brutal data*, or what a
  storage read waits for ([Storage that cannot be read yet](#storage-that-cannot-be-read-yet)).
- On success: navigate to default or last-used screen.
- On error: show message + retry button.
