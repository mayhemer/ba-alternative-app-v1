import React, { useCallback, useEffect, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import type { NavigationState } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { TopBar } from './TopBar';
import { BottomBar } from './BottomBar';
import { ArtistDetailSheet } from '../features/artist-detail/ArtistDetailSheet';
import { ConflictDetailSheet } from '../features/conflicts/ConflictDetailSheet';
import { FeedbackToast } from './FeedbackToast';
import { StarSelector } from '../features/interests/StarSelector';
import { useStarSelectorActions } from '../features/interests/StarSelectorContext';
import { LensPanel } from '../features/social/LensPanel';
import { PlanFilterPanel } from '../screens/my-plan/filter/PlanFilterPanel';
import { LaneOrderPanel } from '../screens/timeline/order/LaneOrderPanel';
import { SearchView } from '../features/search/SearchView';
import { useShareLinkHandler } from '../navigation/useShareLinkHandler';
import { useNowCardLinkHandler } from './useNowCardLinkHandler';
import { NowCardSync } from './NowCardSync';
import { AppNavigator, DRAWER_ROUTE_NAMES } from '../navigation/AppNavigator';
import { restoredNavState, savedNavState } from '../navigation/navState';
import { useSelectedSlug } from '../store/AppContext';
import { readWhenStorageReadable } from '../store/storageReadable';
import { BackHistoryTracker } from '../navigation/BackHistoryTracker';
import { observe, type ScreenName } from '../navigation/backHistory';
import { navigationRef } from '../navigation/navigationRef';
import { useLayoutMode } from '../hooks/useLayoutMode';
import { colors } from '../styling/tokens';

const NAV_STATE_KEY = 'navigation:state';

export function AppShell() {
  // The edition this mount belongs to. A switch remounts AppShell, but only
  // after one more render of the old tree with the new slug (store/StartupGate
  // stops showing the app in an effect): a navigation in that render is still
  // the old edition's.
  const selectedSlug = useSelectedSlug();
  const [slug] = useState(selectedSlug);
  const [initialState, setInitialState] = useState<NavigationState | undefined>(undefined);
  const [isReady, setIsReady] = useState(false);
  const { isShort } = useLayoutMode();
  const { closeOnTouchOutside } = useStarSelectorActions();

  // Sees every touch on its way down without claiming it, so a touch anywhere
  // off the star selector closes it and still does whatever it does.
  const handleTouchCapture = useCallback((event: GestureResponderEvent): boolean => {
    closeOnTouchOutside(event.nativeEvent.pageX, event.nativeEvent.pageY);
    return false;
  }, [closeOnTouchOutside]);

  // Handle incoming add-friend share links (cold start + while running).
  useShareLinkHandler();
  // A tap on the lock-screen now card: My plan at now (cold start + while running).
  useNowCardLinkHandler();

  // The last screen comes back, unless the edition changed since it was saved:
  // another edition starts on the artist list, the navigator's default
  // (navigation/navState restoredNavState). So does a state naming a screen
  // that is gone (Conflicts became My plan).
  useEffect(() => {
    async function restoreState(): Promise<void> {
      // Read again until storage can be read (store/storageReadable): a failed
      // read is not "nothing saved".
      const stored = await readWhenStorageReadable(() => AsyncStorage.getItem(NAV_STATE_KEY));
      setInitialState(restoredNavState(stored === null ? null : JSON.parse(stored), slug, DRAWER_ROUTE_NAMES));
      setIsReady(true);
    }
    void restoreState();
  }, [slug]);

  const handleStateChange = useCallback((state: NavigationState | undefined): void => {
    if (state !== undefined) {
      void AsyncStorage.setItem(NAV_STATE_KEY, JSON.stringify(savedNavState(slug, state)));
      // The back history's only source for the current screen — the navigator's
      // own state never reaches the contexts BackHistoryTracker watches. The
      // drawer's open/closed entry in `state.history` is deliberately ignored.
      const route = state.routes[state.index];
      if (route !== undefined) {
        observe({ screen: route.name as ScreenName });
      }
    }
  }, [slug]);

  if (!isReady) { 
    return <View style={{ flex: 1, backgroundColor: colors.background }} />; 
  }

  return (
    <GestureHandlerRootView className="flex-1" onStartShouldSetResponderCapture={handleTouchCapture}>

      {/* Main app layout — TopBar, screen content, BottomBar.
          left/right edges matter in landscape: without them content sits under
          a notched phone's sensor housing. */}
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom', 'left', 'right']}>
        {/* Dropped on short viewports to give the timeline back its 56 px — the
            hamburger and the lens chip move into the BottomBar there. */}
        {!isShort && <TopBar />}
        {/* The overlays' area: the content and the bottom bar under it. The
            panels and the search cover both, so the search field can sit at
            the bottom edge, where the bar was (hidden meanwhile, still laid
            out: shell/BottomBar.model.ts). */}
        <View className="flex-1">
          <View className="flex-1">
            <NavigationContainer
              ref={navigationRef}
              initialState={initialState}
              onStateChange={handleStateChange}
            >
              <AppNavigator />
            </NavigationContainer>
            {/* Back-button history. Its position here is load-bearing: a sibling
                immediately after NavigationContainer is what registers its back
                handler *after* the navigator's, and so ahead of it in RN's
                last-registered-first queue. See navigation/BackHistoryTracker. */}
            <BackHistoryTracker />
            {/* Short viewports: the bar floats over the content, reclaiming its
                height for the timeline. Screens add BOTTOM_OVERLAY_CLEARANCE so
                their last row scrolls clear of it. */}
            {isShort && <BottomBar />}
          </View>
          {/* Otherwise in-flow, solid, under the content. */}
          {!isShort && <BottomBar />}
          {/* View/share lens panel — drops from under the TopBar over the
              content, the search field at the bottom edge */}
          <LensPanel />
          {/* My plan's filter panel — the same kind of drop-down, in the same place */}
          <PlanFilterPanel />
          {/* A timeline's stage / category order, opened by a long press on it */}
          <LaneOrderPanel />
          {/* Search — over the content and the panels, under the top bar, which
              stays in sight and usable: its buttons close the search and still
              do their job (features/search/SearchView) */}
          <SearchView />
        </View>
      </SafeAreaView>

      {/* Artist detail bottom sheet — in the tree only while it has an artist to
          show, see hooks/useBottomSheetMount */}
      <ArtistDetailSheet />

      {/* Conflict detail sheet — likewise only while it has a conflict to show */}
      <ConflictDetailSheet />

      {/* Star selector — above the sheets, whose stars open it too */}
      <StarSelector />

      {/* Feedback toast — rendered last so it's always above backdrop and sheet */}
      <FeedbackToast />

      {/* The lock-screen now card's hand-over to native code; draws nothing */}
      <NowCardSync />

    </GestureHandlerRootView>
  );
}
