import { describe, expect, it } from 'vitest';
import { blockDropLabel } from '../../../../src/features/editor/selection/block-drag';

describe('block drop hierarchy', () => {
  it('describes user-visible list nesting without counting internal item wrappers', () => {
    expect(blockDropLabel(['doc'])).toBe('页面内');
    expect(blockDropLabel(['doc', 'bulletList'])).toBe('无序列表内');
    expect(blockDropLabel(['doc', 'bulletList', 'listItem', 'taskList'])).toBe('任务列表内（第 2 级列表）');
    expect(blockDropLabel(['doc', 'callout'])).toBe('提示块内');
  });
});
