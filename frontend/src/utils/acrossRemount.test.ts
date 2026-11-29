import { carryAcrossRemount, peekAcrossRemount, takeAcrossRemount } from './acrossRemount';

// ── State across a remount of the app ─────────────────────────────────────────
//
// Dimensions: what was left (a value; null; nothing); reading (peek; take; a
// second take); keys (the same; another).

it('hands back what was left, taken once', () => {
  carryAcrossRemount('k', { a: 1 });
  expect(takeAcrossRemount('k')).toEqual({ a: 1 });
  expect(takeAcrossRemount('k')).toBeNull();
});

it('lets a peek read it without taking it', () => {
  carryAcrossRemount('k', 'v');
  expect(peekAcrossRemount('k')).toBe('v');
  expect(peekAcrossRemount('k')).toBe('v');
  expect(takeAcrossRemount('k')).toBe('v');
});

it('treats leaving null as leaving nothing, over what was left before', () => {
  carryAcrossRemount('k', 'v');
  carryAcrossRemount('k', null);
  expect(peekAcrossRemount('k')).toBeNull();
});

it('keeps keys apart', () => {
  carryAcrossRemount('a', 1);
  carryAcrossRemount('b', 2);
  expect(takeAcrossRemount('a')).toBe(1);
  expect(peekAcrossRemount('b')).toBe(2);
});

it('starts each case with nothing left, from the Jest setup', () => {
  expect(peekAcrossRemount('a')).toBeNull();
  expect(peekAcrossRemount('b')).toBeNull();
});
