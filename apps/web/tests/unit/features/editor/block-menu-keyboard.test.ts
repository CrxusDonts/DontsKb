import { describe, expect, it } from 'vitest';
import { blockMenuIndex } from '../../../../src/features/editor/menus/block-menu-keyboard';
describe('block menu keyboard', () => {
  it('wraps arrows, supports Home/End and leaves unrelated shortcuts alone', () => {
    expect(blockMenuIndex('ArrowDown', 2, 3)).toBe(0);
    expect(blockMenuIndex('ArrowUp', 0, 3)).toBe(2);
    expect(blockMenuIndex('Home', 2, 3)).toBe(0);
    expect(blockMenuIndex('End', 0, 3)).toBe(2);
    expect(blockMenuIndex('x', 0, 3)).toBeNull();
    expect(blockMenuIndex('ArrowDown', 0, 0)).toBeNull();
  });
});
