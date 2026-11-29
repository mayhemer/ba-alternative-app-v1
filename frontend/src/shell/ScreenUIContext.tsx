import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { carryAcrossRemount, takeAcrossRemount } from '../utils/acrossRemount';

// ── Types ─────────────────────────────────────────────────────────────────────

export type FeedbackVariant = 'progress' | 'confirmation' | 'warning';

/**
 * What the toast sits next to (FeedbackToast.model › toastPlacement): the
 * section whose action it reports. None: right under the top bar, clear of the
 * star column. `bottom`: just above the bottom bar, centred across the whole
 * content column, over the star column too (a pinch on My plan). (A star press opens
 * the star selector instead: features/interests/StarSelector.)
 */
export type FeedbackAnchor = { kind: 'my-schedule' } | { kind: 'bottom' };

export type FeedbackMessage = {
  text: string;
  variant: FeedbackVariant;
  anchor?: FeedbackAnchor;
  error?: unknown; // stored on warn() — reserved for future tap-for-detail
};

export type FeedbackOptions = { anchor?: FeedbackAnchor; durationMs?: number };

export type FeedbackTracker = {
  /** Replace spinner with ✓ tick; auto-dismiss after 2 s or on tap. */
  confirm(): void;
  /** Replace spinner with ⚠ icon; stays until tap. Stores error for future detail. */
  warn(error?: unknown): void;
  /** Convenience: awaits promise, calls confirm() on resolve, warn(err) on reject. */
  wrap<T>(promise: Promise<T>): Promise<T | null>;
};

// Slot components are module-level React components that read their own
// contexts directly — no props needed. Using ComponentType (not ReactNode)
// gives stable references so useFocusEffect deps don't fire on every render.
export type TopBarConfig = {
  title: string;
  LeftComponent?: React.ComponentType;
  RightComponent?: React.ComponentType;
};

export type BottomBarConfig = {
  ContentComponent?: React.ComponentType;
};

type ScreenUIState = {
  topBar: TopBarConfig;
  bottomBar: BottomBarConfig;
  feedback: FeedbackMessage | null;
};

type ScreenUIAction =
  | { type: 'SET_TOPBAR'; config: TopBarConfig }
  | { type: 'SET_BOTTOMBAR'; config: BottomBarConfig }
  | { type: 'SET_FEEDBACK'; message: FeedbackMessage | null };

// Actions context is stable — never changes after mount.
// State context changes on every dispatch.
type ScreenUIActionsContextValue = {
  setTopBar: (config: TopBarConfig) => void;
  setBottomBar: (config: BottomBarConfig) => void;
  showFeedback: (text: string, variant?: FeedbackVariant, options?: FeedbackOptions) => void;
  startProgress: (text: string, anchor?: FeedbackAnchor) => FeedbackTracker;
  dismissFeedback: () => void;
};

type ScreenUIStateContextValue = {
  state: ScreenUIState;
};

// ── Defaults ──────────────────────────────────────────────────────────────────

const defaultState: ScreenUIState = {
  topBar: { title: '' },
  bottomBar: {},
  feedback: null,
};

// ── Reducer ───────────────────────────────────────────────────────────────────

function screenUIReducer(state: ScreenUIState, action: ScreenUIAction): ScreenUIState {
  switch (action.type) {
    case 'SET_TOPBAR':
      return { ...state, topBar: action.config };
    case 'SET_BOTTOMBAR':
      return { ...state, bottomBar: action.config };
    case 'SET_FEEDBACK':
      return { ...state, feedback: action.message };
  }
}

// ── A toast across a remount of the app ───────────────────────────────────────
//
// An edition or language switch mounts the app again from scratch, this
// provider included (utils/acrossRemount). A plain toast still up when it
// unmounts is shown again by the next one, with its full time: the user never
// saw it behind the loading screen. A progress toast is not: its tracker's
// confirm and warn belong to the provider that started it.

const TOAST_ACROSS_REMOUNT = 'feedback-toast';

type ToastUp = { text: string; variant: FeedbackVariant; anchor?: FeedbackAnchor; durationMs: number };

// ── Contexts ──────────────────────────────────────────────────────────────────

const ScreenUIActionsContext = createContext<ScreenUIActionsContextValue | null>(null);
const ScreenUIStateContext = createContext<ScreenUIStateContextValue | null>(null);

export function ScreenUIProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(screenUIReducer, defaultState);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The plain toast up now, until it is dismissed, times out or is replaced.
  const toastUpRef = useRef<ToastUp | null>(null);

  // Tracker identity — incremented on each startProgress call.
  // Stale trackers whose id no longer matches are silently ignored (last-one-wins).
  const trackerCounterRef = useRef<number>(0);
  const activeTrackerIdRef = useRef<number>(0);

  const setFeedback = useCallback((message: FeedbackMessage | null): void => {
    dispatch({ type: 'SET_FEEDBACK', message });
  }, []);

  // Stable helper — only refs, no deps
  const clearDismissTimer = useCallback((): void => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const setTopBar = useCallback((config: TopBarConfig): void => {
    dispatch({ type: 'SET_TOPBAR', config });
  }, []);

  const setBottomBar = useCallback((config: BottomBarConfig): void => {
    dispatch({ type: 'SET_BOTTOMBAR', config });
  }, []);

  const dismissFeedback = useCallback((): void => {
    clearDismissTimer();
    activeTrackerIdRef.current = 0;
    toastUpRef.current = null;
    setFeedback(null);
  }, [clearDismissTimer, setFeedback]);

  const showFeedback = useCallback((
    text: string,
    variant: FeedbackVariant = 'confirmation',
    { anchor, durationMs = 2500 }: FeedbackOptions = {},
  ): void => {
    clearDismissTimer();
    activeTrackerIdRef.current = 0;
    toastUpRef.current = { text, variant, anchor, durationMs };
    setFeedback({ text, variant, anchor });
    if (durationMs > 0) {
      dismissTimerRef.current = setTimeout(() => {
        toastUpRef.current = null;
        setFeedback(null);
        dismissTimerRef.current = null;
      }, durationMs);
    }
  }, [clearDismissTimer, setFeedback]);

  const startProgress = useCallback((text: string, anchor?: FeedbackAnchor): FeedbackTracker => {
    clearDismissTimer();

    trackerCounterRef.current += 1;
    const trackerId = trackerCounterRef.current;
    activeTrackerIdRef.current = trackerId;
    toastUpRef.current = null;

    setFeedback({ text, variant: 'progress', anchor });

    function confirm(): void {
      if (activeTrackerIdRef.current !== trackerId) { return; }
      setFeedback({ text, variant: 'confirmation', anchor });
      dismissTimerRef.current = setTimeout(() => {
        if (activeTrackerIdRef.current === trackerId) {
          setFeedback(null);
          activeTrackerIdRef.current = 0;
        }
        dismissTimerRef.current = null;
      }, 2500);
    }

    function warn(error?: unknown): void {
      if (activeTrackerIdRef.current !== trackerId) { return; }
      setFeedback({ text, variant: 'warning', anchor, error });
    }

    async function wrap<T>(promise: Promise<T>): Promise<T | null> {
      try {
        const result = await promise;
        confirm();
        return result;
      } catch (err) {
        warn(err);
        return null;
      }
    }

    return { confirm, warn, wrap };
  }, [clearDismissTimer, setFeedback]);

  // The toast the app this mount replaces left up, shown again; this one's left
  // for the next mount as it unmounts.
  useEffect(() => {
    const carried = takeAcrossRemount<ToastUp>(TOAST_ACROSS_REMOUNT);
    if (carried !== null) {
      showFeedback(carried.text, carried.variant, { anchor: carried.anchor, durationMs: carried.durationMs });
    }
    const toastUp = toastUpRef;
    return () => {
      carryAcrossRemount(TOAST_ACROSS_REMOUNT, toastUp.current);
      clearDismissTimer();
    };
  }, [showFeedback, clearDismissTimer]);

  const actionsValue = useMemo(
    () => ({ setTopBar, setBottomBar, showFeedback, startProgress, dismissFeedback }),
    [setTopBar, setBottomBar, showFeedback, startProgress, dismissFeedback],
  );

  const stateValue = useMemo(() => ({ state }), [state]);

  return (
    <ScreenUIActionsContext.Provider value={actionsValue}>
      <ScreenUIStateContext.Provider value={stateValue}>
        {children}
      </ScreenUIStateContext.Provider>
    </ScreenUIActionsContext.Provider>
  );
}

// ── Hooks ─────────────────────────────────────────────────────────────────────

function useScreenUIActions(): ScreenUIActionsContextValue {
  const ctx = useContext(ScreenUIActionsContext);
  if (ctx === null) {
    throw new Error('useScreenUIActions must be used inside ScreenUIProvider');
  }
  return ctx;
}

function useScreenUIState(): ScreenUIStateContextValue {
  const ctx = useContext(ScreenUIStateContext);
  if (ctx === null) {
    throw new Error('useScreenUIState must be used inside ScreenUIProvider');
  }
  return ctx;
}

// Full access — subscribes to both contexts. Use only in components that
// need to render state (TopBar, BottomBar, FeedbackToast).
export function useScreenUI() {
  const { state } = useScreenUIState();
  const actions = useScreenUIActions();
  return { state, ...actions };
}

export function useFeedback(): (text: string, variant?: FeedbackVariant, options?: FeedbackOptions) => void {
  const { showFeedback } = useScreenUIActions();
  return showFeedback;
}

// Subscribes only to the stable actions context — never re-renders due to
// feedback/topBar/bottomBar state changes.
export function useStartProgress(): (text: string, anchor?: FeedbackAnchor) => FeedbackTracker {
  const { startProgress } = useScreenUIActions();
  return startProgress;
}

/**
 * Register TopBar controls for the current screen.
 * Pass module-level ComponentType references (not inline components) so the
 * ref stays stable and useFocusEffect does not re-fire on every render.
 */
export function useTopBar(config: TopBarConfig): void {
  const { setTopBar } = useScreenUIActions();
  // configRef holds the latest config without being a dep of the callback,
  // so useFocusEffect fires only on focus/blur, not on every config change.
  const configRef = useRef(config);
  configRef.current = config;

  useFocusEffect(
    useCallback(() => {
      setTopBar(configRef.current);
    }, [setTopBar]),
  );
}

/**
 * Register BottomBar content for the current screen.
 */
export function useBottomBar(config: BottomBarConfig): void {
  const { setBottomBar } = useScreenUIActions();
  const configRef = useRef(config);
  configRef.current = config;

  useFocusEffect(
    useCallback(() => {
      setBottomBar(configRef.current);
    }, [setBottomBar]),
  );
}
