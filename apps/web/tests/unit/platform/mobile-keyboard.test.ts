import { expect, it } from 'vitest';
import { mobileKeyboardOverlap } from '../../../src/platform/mobile-keyboard';

it('keeps a fixed Android 17 viewport above the actual IME', () => {
  expect(mobileKeyboardOverlap(340, 952, 952)).toBe(340);
});
it('does not deduct the IME twice when the WebView already resizes', () => {
  expect(mobileKeyboardOverlap(340, 952, 612)).toBe(0);
  expect(mobileKeyboardOverlap(340, 952, 800)).toBe(188);
});
it('clears on dismissal and ignores invalid metrics', () => {
  for (const args of [
    [0, 952, 952],
    [-1, 952, 952],
    [340, 0, 952],
    [340, 952, NaN],
  ])
    expect(mobileKeyboardOverlap(args[0]!, args[1]!, args[2]!)).toBe(0);
});
