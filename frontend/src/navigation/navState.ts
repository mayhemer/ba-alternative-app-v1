import type { NavigationState } from '@react-navigation/native';

/**
 * The saved navigation state, or undefined when it names a route the navigator
 * no longer has. A release that renames or removes a screen (Conflicts → My
 * plan) leaves older installs holding such a state; restoring it would break
 * navigation, so the app starts from the navigator's default instead.
 */
export function sanitizeNavState(
  state: NavigationState | undefined,
  routeNames: readonly string[],
): NavigationState | undefined {
  if (state === undefined) {
    return undefined;
  }
  const known = new Set(routeNames);
  const allKnown = state.routes.every((route) => known.has(route.name))
    && (state.routeNames ?? []).every((name) => known.has(name));
  return allKnown ? state : undefined;
}

// ── Saved per edition ─────────────────────────────────────────────────────────
//
// AppShell saves the state with the edition it was saved under, and mounts
// again from scratch on an edition switch (store/StartupGate) and on a language
// switch (App.tsx). The same edition comes back to its screen; another one
// starts on the navigator's default, the artist list. Decided before the
// navigator exists, so nothing navigates after it is ready.

/** What AppShell stores: the navigator's state and the edition it belongs to. */
export type SavedNavState = { slug: string; state: NavigationState };

export function savedNavState(slug: string, state: NavigationState): SavedNavState {
  return { slug, state };
}

function isNavState(value: unknown): value is NavigationState {
  return typeof value === 'object' && value !== null && Array.isArray((value as NavigationState).routes);
}

/**
 * The state to restore for `slug` from what was stored (parsed JSON, or null
 * when nothing was), or undefined to start on the navigator's default: nothing
 * saved, another edition's state, or one naming a route that is gone. A bare
 * state, as releases before the edition was saved with it stored, counts as
 * the selected edition's.
 */
export function restoredNavState(
  saved: unknown,
  slug: string,
  routeNames: readonly string[],
): NavigationState | undefined {
  if (isNavState(saved)) {
    return sanitizeNavState(saved, routeNames);
  }
  if (typeof saved !== 'object' || saved === null) {
    return undefined;
  }
  const { slug: savedSlug, state } = saved as Partial<SavedNavState>;
  if (savedSlug !== slug || !isNavState(state)) {
    return undefined;
  }
  return sanitizeNavState(state, routeNames);
}
