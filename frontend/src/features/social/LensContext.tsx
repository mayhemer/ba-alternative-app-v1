import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useExclusiveOverlay } from '../../hooks/useExclusiveOverlay';
import type { LensScope } from '../../lib/interestUtils';
import { getUiState, setLensScope } from '../../store/uiStatePersistence';
import { useSelectedSlug } from '../../store/AppContext';
import { getLoadedFriends } from '../../cache/socialCache';
import { carryAcrossRemount, peekAcrossRemount, takeAcrossRemount } from '../../utils/acrossRemount';

// The "lens" is the global source+filter that the artist list and both timelines
// read from. It supersedes the old per-screen `interestFilter`.
//
// Panel open-state lives in a SEPARATE context so toggling the panel does not
// re-render the (expensive) timeline/list consumers that only read `scope`.

type LensContextValue = {
  scope: LensScope;
  setScope: (scope: LensScope) => void;
};

type LensPanelContextValue = {
  isOpen: boolean;
  toggle: () => void;
  /** Opens the panel; a no-op while it is open (a pull past a screen's top). */
  open: () => void;
  close: () => void;
};

// ── The scope across a remount of the app ─────────────────────────────────────
//
// An edition or language switch mounts the app again from scratch, this
// provider included (utils/acrossRemount), and a friend's scope is never
// remembered for the next launch (setLensScope). The scope in effect at unmount
// carries over to the next provider: a friend's only while that friend is in
// the edition it mounts in, as after a share link switched to the friend's
// edition, or a language switch; otherwise the remembered scope.

const SCOPE_ACROSS_REMOUNT = 'lens-scope';

function carriedScope(slug: string): LensScope | null {
  const scope = peekAcrossRemount<LensScope>(SCOPE_ACROSS_REMOUNT);
  if (scope?.kind === 'friend' && !getLoadedFriends(slug).some((f) => f.token === scope.token)) {
    return null;
  }
  return scope;
}

const LensContext = createContext<LensContextValue | null>(null);
const LensPanelContext = createContext<LensPanelContextValue | null>(null);

export function LensProvider({ children }: { children: React.ReactNode }) {
  // Starts from the scope StartupGate loaded with the rest of the UI state,
  // rather than hydrating in an effect. Hydrating late re-rendered every list
  // and timeline once more after their first paint — and, arriving after the
  // back history's first observation, was recorded as a move the user made.
  // A scope carried over a remount comes first; read here, taken in an effect,
  // so the render stays pure.
  const slug = useSelectedSlug();
  const [scope, setScopeState] = useState<LensScope>(() => carriedScope(slug) ?? getUiState('lensScope'));
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => {
    takeAcrossRemount(SCOPE_ACROSS_REMOUNT);
    return () => { carryAcrossRemount(SCOPE_ACROSS_REMOUNT, scopeRef.current); };
  }, []);
  const [isOpen, setIsOpen] = useState(false);

  // Remembered for the next launch; a friend's scope is not (see setLensScope).
  useEffect(() => {
    setLensScope(scope);
  }, [scope]);

  const toggle = useCallback((): void => { setIsOpen((prev) => !prev); }, []);
  const open = useCallback((): void => { setIsOpen(true); }, []);
  const close = useCallback((): void => { setIsOpen(false); }, []);

  // Screen exclusivity: the panel closes when another overlay opens, and
  // announces itself whenever it becomes visible. Driven off `isOpen` rather
  // than from `toggle` so every route to opening the panel is covered.
  const notifyOpening = useExclusiveOverlay(close);
  useEffect(() => {
    if (isOpen) { notifyOpening(); }
  }, [isOpen, notifyOpening]);

  const scopeValue = useMemo(() => ({ scope, setScope: setScopeState }), [scope]);
  const panelValue = useMemo(() => ({ isOpen, toggle, open, close }), [isOpen, toggle, open, close]);

  return (
    <LensContext.Provider value={scopeValue}>
      <LensPanelContext.Provider value={panelValue}>
        {children}
      </LensPanelContext.Provider>
    </LensContext.Provider>
  );
}

export function useLens(): LensContextValue {
  const ctx = useContext(LensContext);
  if (ctx === null) {
    throw new Error('useLens must be used inside LensProvider');
  }
  return ctx;
}

export function useLensPanel(): LensPanelContextValue {
  const ctx = useContext(LensPanelContext);
  if (ctx === null) {
    throw new Error('useLensPanel must be used inside LensProvider');
  }
  return ctx;
}
