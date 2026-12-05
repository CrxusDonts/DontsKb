// @vitest-environment jsdom
import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';
import { describe, expect, it } from 'vitest';

describe('renderRichBlockElement chartPalette option', () => {
  const multiSeriesBar = JSON.stringify({
    type: 'bar',
    title: '月度对比',
    categories: ['一月', '二月'],
    series: [
      { name: '计划', values: [40, 60] },
      { name: '实际', values: [50, 70] },
    ],
  });

  const lineChart = JSON.stringify({
    type: 'line',
    title: '趋势',
    categories: ['W1', 'W2'],
    series: [
      { name: '甲', values: [10, 20] },
      { name: '乙', values: [15, 25] },
    ],
  });

  it('defaults to the existing blog chart palette when options are omitted or empty', () => {
    const defaultRendered = renderRichBlockElement('dontskb-chart', multiSeriesBar);
    expect(defaultRendered.ok).toBe(true);
    const defaultBars = defaultRendered.element.querySelectorAll('.rich-chart-bar');
    expect(defaultBars[0]?.getAttribute('fill')).toBe('#c4573a');
    expect(defaultBars[2]?.getAttribute('fill')).toBe('#3b6ea5');

    const emptyPaletteRendered = renderRichBlockElement('dontskb-chart', multiSeriesBar, { chartPalette: [] });
    expect(emptyPaletteRendered.ok).toBe(true);
    const fallbackBars = emptyPaletteRendered.element.querySelectorAll('.rich-chart-bar');
    expect(fallbackBars[0]?.getAttribute('fill')).toBe('#c4573a');
    expect(fallbackBars[2]?.getAttribute('fill')).toBe('#3b6ea5');
  });

  it('applies custom chartPalette tokens to SVG fills, strokes, and legend dots', () => {
    const nativePalette = ['var(--kb-amber)', 'var(--kb-ink)'] as const;

    const barRendered = renderRichBlockElement('dontskb-chart', multiSeriesBar, { chartPalette: nativePalette });
    expect(barRendered.ok).toBe(true);
    const bars = barRendered.element.querySelectorAll('.rich-chart-bar');
    expect(bars[0]?.getAttribute('fill')).toBe('var(--kb-amber)');
    expect(bars[2]?.getAttribute('fill')).toBe('var(--kb-ink)');
    const dots = barRendered.element.querySelectorAll<HTMLElement>('.rich-legend-dot');
    expect(dots[0]?.style.backgroundColor).toBe('var(--kb-amber)');
    expect(dots[1]?.style.backgroundColor).toBe('var(--kb-ink)');

    const lineRendered = renderRichBlockElement('dontskb-chart', lineChart, { chartPalette: nativePalette });
    expect(lineRendered.ok).toBe(true);
    const lines = lineRendered.element.querySelectorAll('polyline');
    expect(lines[0]?.getAttribute('stroke')).toBe('var(--kb-amber)');
    expect(lines[1]?.getAttribute('stroke')).toBe('var(--kb-ink)');
  });
});
