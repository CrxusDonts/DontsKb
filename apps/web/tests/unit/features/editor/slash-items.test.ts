import { describe, expect, it } from 'vitest';

import { filterSlashItems } from '../../../../src/features/editor/menus/slash-items';

describe('slash command filtering', () => {
  it('finds image and attachment entries by Chinese aliases', () => {
    expect(filterSlashItems('图片').map(item => item.id)).toEqual(['image']);
    expect(filterSlashItems('附件').map(item => item.id)).toEqual(['attachment']);
  });

  it('finds commands by Chinese keywords and English aliases', () => {
    expect(filterSlashItems('代办').map(item => item.id)).toContain('task-list');
    expect(filterSlashItems('code').map(item => item.id)).toEqual(['code-block']);
    expect(filterSlashItems('bulleted list').map(item => item.id)).toEqual(['bullet-list']);
    expect(filterSlashItems('提示块').map(item => item.id)).toEqual(['callout']);
    expect(filterSlashItems('警告').map(item => item.id)).toEqual(['callout']);
  });

  it('assigns every command to a visible category', () => {
    expect(new Set(filterSlashItems('').map(item => item.category))).toEqual(
      new Set(['text', 'list', 'advanced', 'media']),
    );
  });

  it('matches non-contiguous fuzzy queries while keeping the command order stable', () => {
    expect(filterSlashItems('h3').map(item => item.id)).toEqual(['heading-3']);
    expect(filterSlashItems('ord list').map(item => item.id)).toEqual(['ordered-list']);
  });

  it('returns all commands for an empty query and no commands for an unknown query', () => {
    expect(filterSlashItems('')).toHaveLength(20);
    expect(filterSlashItems('definitely-missing')).toEqual([]);
  });
});

it('finds Mermaid diagrams by mer', () => {
  expect(filterSlashItems('mer').map(item => item.label)).toContain('Mermaid 图表');
});
