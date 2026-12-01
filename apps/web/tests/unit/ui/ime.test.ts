import { describe, expect, it } from 'vitest';
import { isImeComposing } from '@dontskb/editor/browser/ime';

describe('isImeComposing', () => {
  for (const key of ['Enter', 'Escape']) {
    for (const signal of [{ isComposing: true }, { key: 'Process' }, { keyCode: 229 }]) {
      it(`guards ${key} with ${JSON.stringify(signal)} on native and React events`, () => {
        const event = { key, isComposing: false, ...signal };
        expect(isImeComposing(event)).toBe(true);
        expect(isImeComposing({ key: event.key, nativeEvent: event })).toBe(true);
      });
    }
    it(`allows ordinary ${key}`, () => {
      expect(isImeComposing({ key, isComposing: false, keyCode: 13 })).toBe(false);
      expect(isImeComposing({ key, nativeEvent: { key, isComposing: false } })).toBe(false);
    });
  }
});
