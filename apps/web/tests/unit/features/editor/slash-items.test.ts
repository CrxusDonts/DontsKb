import { describe, expect, it } from 'vitest';

import { filterSlashItems } from '@dontskb/editor';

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
    expect(new Set(filterSlashItems('').map(item => item.category))).toEqual(new Set(['basic', 'structure', 'media']));
  });

  it('matches non-contiguous fuzzy queries while keeping the command order stable', () => {
    expect(filterSlashItems('h3').map(item => item.id)).toEqual(['heading-3']);
    expect(filterSlashItems('ord list').map(item => item.id)).toEqual(['ordered-list']);
  });

  it('finds commands by Chinese pinyin initial aliases', () => {
    expect(filterSlashItems('bt').map(item => item.id)).toEqual(
      expect.arrayContaining(['heading-1', 'heading-2', 'heading-3']),
    );
    expect(filterSlashItems('lb').map(item => item.id)).toEqual(
      expect.arrayContaining(['bullet-list', 'ordered-list', 'task-list']),
    );
    expect(filterSlashItems('dm').map(item => item.id)).toContain('code-block');
    expect(filterSlashItems('tp').map(item => item.id)).toContain('image');
    expect(filterSlashItems('bg').map(item => item.id)).toContain('table');
    expect(filterSlashItems('ts').map(item => item.id)).toContain('callout');
    expect(filterSlashItems('zd').map(item => item.id)).toContain('details');
    expect(filterSlashItems('fl').map(item => item.id)).toEqual(expect.arrayContaining(['columns-2', 'columns-3']));
  });

  it('finds ask-ai command by English and Chinese aliases', () => {
    expect(filterSlashItems('ai').map(item => item.id)).toContain('ask-ai');
    expect(filterSlashItems('写作').map(item => item.id)).toContain('ask-ai');
    expect(filterSlashItems('wai').map(item => item.id)).toContain('ask-ai');
  });

  it('returns all commands for an empty query and no commands for an unknown query', () => {
    expect(filterSlashItems('')).toHaveLength(26);
    expect(filterSlashItems('definitely-missing')).toEqual([]);
  });
});

it('finds Mermaid diagrams and rich block templates by keyword', () => {
  expect(filterSlashItems('mer').map(item => item.label)).toContain('Mermaid 图表');
  expect(filterSlashItems('指标卡').map(item => item.id)).toContain('rich-metrics');
  expect(filterSlashItems('时间线').map(item => item.id)).toContain('rich-timeline');
  expect(filterSlashItems('分栏视图').map(item => item.id)).toContain('rich-tabs');
  expect(filterSlashItems('数据图表').map(item => item.id)).toContain('rich-chart');
  expect(filterSlashItems('思维导图').map(item => item.id)).toContain('rich-mindmap');
  expect(filterSlashItems('swdt').map(item => item.id)).toContain('rich-mindmap');
});
