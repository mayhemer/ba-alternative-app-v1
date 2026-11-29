import AsyncStorage from '@react-native-async-storage/async-storage';
import { hydrateInterests } from '../cache/cacheService';
import { hydrateNotes } from '../cache/notesCache';
import { hydrateSocial } from '../cache/socialCache';
import { migrateLocalStorage } from './storageMigration';
import { DEFAULT_SCOPE, type LensScope } from '../lib/interestUtils';
import { loadLanguageChoice } from '../i18n/languageSources';

// ─────────────────────────────────────────────────────────────────────────────
// Single owner of all persisted timeline UI state. Holds an in-memory snapshot
// (always read synchronously and kept current) and persists changes to
// AsyncStorage with a short internal debounce that coalesces bursts (e.g. the
// drag-end + momentum-end pair at the end of a scroll) into one write.
//
// AsyncStorage is used on every platform (localStorage on web, native store on
// iOS/Android), so the UI-restore pattern is identical everywhere. The snapshot
// updates synchronously on every set, so restore reads are never stale even
// while a write is still pending.
// ─────────────────────────────────────────────────────────────────────────────

// ── Storage keys ──────────────────────────────────────────────────────────────

const KEY_HIDDEN_CATS    = 'timeline:hiddenCategories';   // existing — JSON string[]
const KEY_LANE_ORDER     = 'timeline:laneOrder';          // new      — Record<screenKey, categoryId[]>
const KEY_SCROLL_POS     = 'timeline:scrollPositions:v2'; // existing — Record<screenKey, Record<dayStart, x>>
const KEY_SELECTED_DAY   = 'timeline:selectedDayStart';   // new      — Record<screenKey, dayStart>
const KEY_LENS_SCOPE     = 'lens:scope:v2';               // existing — LensScope, never a friend's (v2: level 'will_go', see storageMigration)
const KEY_PLAN_FILTERS   = 'plan:filters';                // new      — PlanFilters (My plan's filter panel)

const WRITE_DEBOUNCE_MS = 300;

// ── Types ─────────────────────────────────────────────────────────────────────

export type ScrollPositions = Record<string, Record<string, number>>; // screenKey → dayStart → x
export type SelectedDayMap  = Record<string, number>;                  // screenKey → dayStart
export type LaneOrders      = Record<string, string[]>;                // screenKey → categoryIds, top first

/** My plan's filter: All sets, Must-see and Maybe, Must-see only, Only conflicts. */
export type PlanLevel = 'all' | 'maybe' | 'must' | 'conflicts';
export type PlanFilters = { level: PlanLevel };

const PLAN_LEVELS: readonly PlanLevel[] = ['all', 'maybe', 'must', 'conflicts'];

// Must-see and Maybe: a first star tap makes a Maybe, which the plan must show.
const DEFAULT_PLAN_FILTERS: PlanFilters = { level: 'maybe' };

type Snapshot = {
  hiddenCategories: string[];
  laneOrder: LaneOrders;
  scrollPositions: ScrollPositions;
  selectedDayStart: SelectedDayMap;
  lensScope: LensScope;
  planFilters: PlanFilters;
};

export type UiStateKey = keyof Snapshot;

type Entry<K extends UiStateKey> = {
  storageKey: string;
  parse: (raw: string) => Snapshot[K];
  serialize: (value: Snapshot[K]) => string;
  fallback: () => Snapshot[K];
};

const ENTRIES: { [K in UiStateKey]: Entry<K> } = {
  hiddenCategories: {
    storageKey: KEY_HIDDEN_CATS,
    parse: (raw) => JSON.parse(raw) as string[],
    serialize: (value) => JSON.stringify(value),
    fallback: () => [],
  },
  laneOrder: {
    storageKey: KEY_LANE_ORDER,
    parse: (raw) => JSON.parse(raw) as LaneOrders,
    serialize: (value) => JSON.stringify(value),
    fallback: () => ({}),
  },
  scrollPositions: {
    storageKey: KEY_SCROLL_POS,
    parse: (raw) => JSON.parse(raw) as ScrollPositions,
    serialize: (value) => JSON.stringify(value),
    fallback: () => ({}),
  },
  selectedDayStart: {
    storageKey: KEY_SELECTED_DAY,
    parse: (raw) => JSON.parse(raw) as SelectedDayMap,
    serialize: (value) => JSON.stringify(value),
    fallback: () => ({}),
  },
  // The lens persists only "everything" and "my picks": the app never launches
  // viewing a friend. A friend scope found in storage (older builds) is ignored.
  lensScope: {
    storageKey: KEY_LENS_SCOPE,
    parse: (raw) => {
      const stored = JSON.parse(raw) as LensScope;
      return stored.kind === 'friend' ? DEFAULT_SCOPE : stored;
    },
    serialize: (value) => JSON.stringify(value),
    fallback: () => DEFAULT_SCOPE,
  },
  // An older build saved two switches; they load as the filter that shows the
  // same list. Anything unknown falls back to the default.
  planFilters: {
    storageKey: KEY_PLAN_FILTERS,
    parse: (raw) => {
      const stored = JSON.parse(raw) as { level?: unknown; showMaybe?: unknown; conflictsOnly?: unknown };
      if (PLAN_LEVELS.includes(stored.level as PlanLevel)) {
        return { level: stored.level as PlanLevel };
      }
      if (stored.conflictsOnly === true) {
        return { level: 'conflicts' };
      }
      if (stored.showMaybe === true) {
        return { level: 'maybe' };
      }
      if (stored.showMaybe === false) {
        return { level: 'must' };
      }
      return DEFAULT_PLAN_FILTERS;
    },
    serialize: (value) => JSON.stringify(value),
    fallback: () => DEFAULT_PLAN_FILTERS,
  },
};

const KEYS = Object.keys(ENTRIES) as UiStateKey[];

// ── In-memory snapshot ──────────────────────────────────────────────────────

let snapshot: Snapshot = {
  hiddenCategories: ENTRIES.hiddenCategories.fallback(),
  laneOrder: ENTRIES.laneOrder.fallback(),
  scrollPositions: ENTRIES.scrollPositions.fallback(),
  selectedDayStart: ENTRIES.selectedDayStart.fallback(),
  lensScope: ENTRIES.lensScope.fallback(),
  planFilters: ENTRIES.planFilters.fallback(),
};

// ── Hydration ────────────────────────────────────────────────────────────────

// False until the snapshot has been read from storage. Each key is written whole,
// so a write before that would put a default (plus the one change) over the
// stored value: the writes are dropped until then (see flushDirty). Nothing can
// write before it in the app, since the splash stays up until it has been read.
let snapshotRead = false;

// Rejects when storage cannot be read (the phone not unlocked since a restart),
// so StartupGate reads it again rather than starting from the fallbacks.
async function hydrateUiState(): Promise<void> {
  for (const key of KEYS) {
    const raw = await AsyncStorage.getItem(ENTRIES[key].storageKey);
    if (raw === null) {
      continue;
    }
    try {
      const parsed = ENTRIES[key].parse(raw);
      snapshot = { ...snapshot, [key]: parsed } as Snapshot;
    } catch {
      // Corrupt value — keep the fallback already in the snapshot.
    }
  }
  snapshotRead = true;
}

/**
 * Load all local persisted state (UI-state snapshot, the language chosen in
 * Settings, and the slug's local interests, notes, friends and own share) before the
 * splash lifts, so the providers can start from it and the app opens in its
 * language. Stored data from older builds is migrated first.
 *
 * A stored value that cannot be parsed falls back to its default. Storage that
 * cannot be read at all (the phone not unlocked since a restart) rejects:
 * StartupGate keeps the splash up and calls this again (store/storageReadable),
 * because opening on defaults would show the app empty and then write the
 * defaults over the real data. Safe to repeat: it only reads, and the migration
 * resolves a half-done run.
 */
export async function hydrateLocalState(slug: string): Promise<void> {
  await migrateLocalStorage();
  await Promise.all([
    hydrateUiState(),
    loadLanguageChoice(),
    hydrateInterests(slug),
    hydrateNotes(slug),
    hydrateSocial(slug),
  ]);
}

// ── Reads ──────────────────────────────────────────────────────────────────

export function getUiState<K extends UiStateKey>(key: K): Snapshot[K] {
  return snapshot[key];
}

// ── Writes (snapshot sync, storage debounced) ────────────────────────────────

const dirty = new Set<UiStateKey>();
let writeTimer: ReturnType<typeof setTimeout> | null = null;

function flushDirty(): void {
  if (!snapshotRead) {
    dirty.clear();
    return;
  }
  dirty.forEach((key) => {
    // key is a union here; serialize/value share the same K at runtime but TS
    // widens to the intersection, so read through a loosened view.
    const entry = ENTRIES[key] as Entry<UiStateKey> & { serialize: (value: unknown) => string };
    void AsyncStorage.setItem(entry.storageKey, entry.serialize(snapshot[key])).catch(() => undefined);
  });
  dirty.clear();
}

function scheduleWrite(): void {
  if (writeTimer !== null) {
    return;
  }
  writeTimer = setTimeout(() => {
    writeTimer = null;
    flushDirty();
  }, WRITE_DEBOUNCE_MS);
}

function setUiState<K extends UiStateKey>(key: K, value: Snapshot[K]): void {
  snapshot = { ...snapshot, [key]: value } as Snapshot;
  dirty.add(key);
  scheduleWrite();
}

// ── Public mutators (the only way components write UI state) ──────────────────

export function setHiddenCategories(list: string[]): void {
  setUiState('hiddenCategories', list);
}

/** Remembers the order of a timeline screen's lanes (screens/timeline/order), top first. */
export function setLaneOrder(screenKey: string, order: string[]): void {
  setUiState('laneOrder', { ...snapshot.laneOrder, [screenKey]: order });
}

/**
 * Remembers the lens for the next launch. A friend's scope is not remembered —
 * the app never opens viewing a friend — so it leaves the last own scope stored.
 */
export function setLensScope(scope: LensScope): void {
  if (scope.kind === 'friend') {
    return;
  }
  if (JSON.stringify(scope) === JSON.stringify(snapshot.lensScope)) {
    return;
  }
  setUiState('lensScope', scope);
}

export function setPlanFilters(filters: PlanFilters): void {
  setUiState('planFilters', filters);
}

export function setSelectedDay(screenKey: string, dayStart: number): void {
  setUiState('selectedDayStart', { ...snapshot.selectedDayStart, [screenKey]: dayStart });
}

export function getSelectedDay(screenKey: string): number | undefined {
  return snapshot.selectedDayStart[screenKey];
}

export function setScroll(screenKey: string, dayStart: number, x: number): void {
  const forScreen = { ...(snapshot.scrollPositions[screenKey] ?? {}), [String(dayStart)]: x };
  setUiState('scrollPositions', { ...snapshot.scrollPositions, [screenKey]: forScreen });
}

export function getScroll(screenKey: string, dayStart: number): number | undefined {
  return snapshot.scrollPositions[screenKey]?.[String(dayStart)];
}
