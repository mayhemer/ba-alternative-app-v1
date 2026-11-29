import React from 'react';
import { act, render } from '@testing-library/react-native';
import { ScreenUIProvider, useScreenUI, type FeedbackMessage } from './ScreenUIContext';

// ── A toast across a remount of the app ───────────────────────────────────────
//
// An edition or language switch mounts the app again from scratch, this
// provider included (store/StartupGate, App.tsx). A toast still up when the
// provider unmounts comes back on the next one, with its full time again: the
// user never saw it behind the loading screen.
//
// Dimensions: the toast at unmount (up; dismissed; timed out; a progress
// toast); time after the remount (within its full time; past it).

type View = Awaited<ReturnType<typeof render>>;

let ui: ReturnType<typeof useScreenUI>;
let feedback: FeedbackMessage | null = null;

function Probe() {
  ui = useScreenUI();
  feedback = ui.state.feedback;
  return null;
}

async function mount(): Promise<View> {
  const view = await render(<ScreenUIProvider><Probe /></ScreenUIProvider>);
  await act(async () => { await Promise.resolve(); });
  return view;
}

async function remount(view: View): Promise<void> {
  await act(async () => { await view.unmount(); });
  feedback = null;
  await mount();
}

async function wait(ms: number): Promise<void> {
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, ms); }); });
}

it('shows a toast still up at unmount again on the next mount', async () => {
  const view = await mount();
  await act(async () => { ui.showFeedback('Viewing Eva\'s schedule', 'confirmation', { anchor: { kind: 'bottom' } }); });
  await remount(view);
  expect(feedback).toEqual({ text: 'Viewing Eva\'s schedule', variant: 'confirmation', anchor: { kind: 'bottom' } });
});

it('gives it its full time again after the remount', async () => {
  const view = await mount();
  await act(async () => { ui.showFeedback('Saved', 'confirmation', { durationMs: 300 }); });
  await wait(200);
  await remount(view);
  await wait(200);
  // 400 ms since it was first shown: past its 300, within 300 of the remount.
  expect(feedback?.text).toBe('Saved');
  await wait(200);
  expect(feedback).toBeNull();
});

it('does not bring back a toast dismissed before the unmount', async () => {
  const view = await mount();
  await act(async () => { ui.showFeedback('Saved'); });
  await act(async () => { ui.dismissFeedback(); });
  await remount(view);
  expect(feedback).toBeNull();
});

it('does not bring back a toast that timed out before the unmount', async () => {
  const view = await mount();
  await act(async () => { ui.showFeedback('Saved', 'confirmation', { durationMs: 50 }); });
  await wait(100);
  expect(feedback).toBeNull();
  await remount(view);
  expect(feedback).toBeNull();
});

it('does not bring back a progress toast, whose tracker belongs to the old provider', async () => {
  const view = await mount();
  await act(async () => { ui.startProgress('Sharing…'); });
  await remount(view);
  expect(feedback).toBeNull();
});

it('shows nothing on a mount with no toast before it', async () => {
  await mount();
  expect(feedback).toBeNull();
});
