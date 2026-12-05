// @vitest-environment jsdom
import {
  applyMindMapThemeVariables,
  buildMindElixirTheme,
  fromMindElixirData,
  toMindElixirData,
} from '@dontskb/editor/browser/mindmap-adapter';
import { parseMindMapMarkdown } from '@dontskb/editor/rich-blocks';
import { describe, expect, it } from 'vitest';

describe('mindmap-adapter conversions and theming', () => {
  it('converts MindMapBlockData <-> MindElixirData while preserving notes and both-side balance', () => {
    const parsed = parseMindMapMarkdown(
      [
        '---',
        'layout: both',
        '---',
        '# 主题',
        '> 根备注',
        '## 右分支一',
        '- 子节点',
        '  > 子备注',
        '## 右分支二',
        '## 左分支三',
      ].join('\n'),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('expected ok');

    const elixir = toMindElixirData(parsed.data);
    expect(elixir.direction).toBe(2);
    expect(elixir.nodeData.note).toBe('根备注');
    expect(elixir.nodeData.tags?.[0]).toEqual({ text: '注', className: 'kb-mm-note-badge' });
    expect(elixir.nodeData.children?.map(c => c.direction)).toEqual([1, 1, 0]);
    expect(elixir.nodeData.children?.[0]?.children?.[0]?.note).toBe('子备注');

    const roundTripped = fromMindElixirData(elixir, 'both');
    expect(roundTripped).toEqual(parsed.data);
  });

  it('maps theme tokens to neutral --kb-mm-* variables and single monochrome palette', () => {
    const host = document.createElement('div');
    const tokens = {
      bg: '#fafcfd',
      surface: '#eff4f7',
      rootBg: '#dbe8ee',
      rootBorder: '#54839b',
      border: '#c7d6df',
      line: '#54839b',
      ink: '#18232b',
      inkMuted: '#516270',
      accent: '#54839b',
      accentSoft: '#dbe8ee',
      fontFamily: 'system-ui, sans-serif',
    };
    applyMindMapThemeVariables(host, tokens);
    expect(host.style.getPropertyValue('--kb-mm-bg')).toBe('#fafcfd');
    expect(host.style.getPropertyValue('--kb-mm-accent')).toBe('#54839b');

    const meTheme = buildMindElixirTheme(tokens, false);
    expect(meTheme.palette).toEqual(['#54839b']);
    expect(meTheme.cssVar?.['--selected']).toBe('#54839b');
    expect(meTheme.cssVar?.['--root-color']).toBe('#18232b');
  });
});
