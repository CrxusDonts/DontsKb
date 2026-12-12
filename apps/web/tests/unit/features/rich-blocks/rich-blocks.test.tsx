import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  DONTSKB_RICH_BLOCK_LANGUAGES,
  isDontskbRichBlockLanguage,
  parseRichBlock,
  RichBlockView,
  richBlockKindLabel,
} from '../../../../src/features/rich-blocks';

describe('rich-blocks schema & language helpers', () => {
  it('recognizes all supported dontskb-* rich block languages and labels', () => {
    expect(DONTSKB_RICH_BLOCK_LANGUAGES).toEqual([
      'dontskb-chart',
      'dontskb-metrics',
      'dontskb-timeline',
      'dontskb-tabs',
      'dontskb-mindmap',
    ]);

    expect(isDontskbRichBlockLanguage('dontskb-chart')).toBe(true);
    expect(isDontskbRichBlockLanguage(' DONTSKB-METRICS ')).toBe(true);
    expect(isDontskbRichBlockLanguage('dontskb-timeline')).toBe(true);
    expect(isDontskbRichBlockLanguage('dontskb-tabs')).toBe(true);
    expect(isDontskbRichBlockLanguage('dontskb-mindmap')).toBe(true);
    expect(isDontskbRichBlockLanguage('mermaid')).toBe(false);
    expect(isDontskbRichBlockLanguage(null)).toBe(false);
    expect(isDontskbRichBlockLanguage(undefined)).toBe(false);

    expect(richBlockKindLabel('dontskb-chart')).toBe('图表');
    expect(richBlockKindLabel('dontskb-metrics')).toBe('指标卡');
    expect(richBlockKindLabel('dontskb-timeline')).toBe('时间线');
    expect(richBlockKindLabel('dontskb-tabs')).toBe('分栏视图');
    expect(richBlockKindLabel('dontskb-mindmap')).toBe('思维导图');
    expect(richBlockKindLabel('unknown')).toBe('结构化视图');
  });

  it('validates chart payloads across single-series, multi-series, and invalid bounds', () => {
    const validBar = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'bar',
        title: '季度阅读量',
        unit: '篇',
        data: [
          { label: 'Q1', value: 12, note: '起步阶段' },
          { label: 'Q2', value: 19 },
        ],
      }),
    );
    expect(validBar.ok).toBe(true);

    const validMulti = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'line',
        categories: ['一月', '二月', '三月'],
        series: [
          { name: '笔记', values: [10, 15, 22] },
          { name: '收集', values: [8, 12, 18] },
        ],
      }),
    );
    expect(validMulti.ok).toBe(true);

    const pieWithSeries = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'pie',
        categories: ['A', 'B'],
        series: [{ name: 'S1', values: [1, 2] }],
      }),
    );
    expect(pieWithSeries.ok).toBe(false);

    const pieNegative = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'pie',
        data: [
          { label: 'A', value: -5 },
          { label: 'B', value: 10 },
        ],
      }),
    );
    expect(pieNegative.ok).toBe(false);

    const pieZeroSum = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'pie',
        data: [{ label: 'A', value: 0 }],
      }),
    );
    expect(pieZeroSum.ok).toBe(false);

    const mismatchedSeries = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'bar',
        categories: ['A', 'B'],
        series: [{ name: 'S1', values: [1] }],
      }),
    );
    expect(mismatchedSeries.ok).toBe(false);

    const tooManyItems = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'bar',
        data: Array.from({ length: 25 }, (_, i) => ({ label: `Item ${i}`, value: i })),
      }),
    );
    expect(tooManyItems.ok).toBe(false);
  });

  it('validates metrics, timeline, and tabs payloads and rejects malformed schemas', () => {
    expect(
      parseRichBlock(
        'dontskb-metrics',
        JSON.stringify({
          columns: 3,
          items: [{ label: '活跃天数', value: 42, delta: '+12%', trend: 'up' }],
        }),
      ).ok,
    ).toBe(true);

    expect(
      parseRichBlock(
        'dontskb-metrics',
        JSON.stringify({
          columns: 5,
          items: [{ label: '活跃天数', value: 42 }],
        }),
      ).ok,
    ).toBe(false);

    expect(
      parseRichBlock(
        'dontskb-timeline',
        JSON.stringify({
          items: [{ time: '2026-Q1', title: '完成初版', status: 'done' }],
        }),
      ).ok,
    ).toBe(true);

    expect(
      parseRichBlock(
        'dontskb-timeline',
        JSON.stringify({
          items: [{ title: '' }],
        }),
      ).ok,
    ).toBe(false);

    expect(
      parseRichBlock(
        'dontskb-tabs',
        JSON.stringify({
          tabs: [{ label: '概览', summary: '总结', items: ['要点一'] }],
        }),
      ).ok,
    ).toBe(true);

    expect(
      parseRichBlock(
        'dontskb-tabs',
        JSON.stringify({
          tabs: Array.from({ length: 9 }, (_, i) => ({ label: `Tab ${i}` })),
        }),
      ).ok,
    ).toBe(false);
  });
});

describe('RichBlockView rendering & interactions', () => {
  it('renders single-series bar chart with hover/focus readout and 图表 / 数据表 toggle', async () => {
    const user = userEvent.setup();
    const source = JSON.stringify({
      type: 'bar',
      title: '周度产出',
      subtitle: '最近四周完成文档数',
      unit: '篇',
      data: [
        { label: '第一周', value: 5, note: '启动' },
        { label: '第二周', value: 9, note: '加速' },
      ],
    });

    render(<RichBlockView language="dontskb-chart" source={source} />);

    expect(screen.getByRole('heading', { name: '周度产出' })).toBeInTheDocument();
    expect(screen.getByText('最近四周完成文档数')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '周度产出 图表' })).toBeInTheDocument();

    const secondBar = screen.getByRole('button', { name: '第二周: 9 篇' });
    fireEvent.mouseEnter(secondBar);
    const readout = screen.getByRole('status');
    expect(readout).toHaveTextContent('第二周');
    expect(readout).toHaveTextContent('（加速）');
    expect(readout).toHaveTextContent('9 篇');

    await user.click(screen.getByRole('radio', { name: '数据表' }));
    expect(screen.queryByRole('img', { name: '周度产出 图表' })).not.toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('第一周');
    expect(table).toHaveTextContent('9 篇');
    expect(table).toHaveTextContent('加速');

    await user.click(screen.getByRole('radio', { name: '图表' }));
    expect(screen.getByRole('img', { name: '周度产出 图表' })).toBeInTheDocument();
  });

  it('renders multi-series line chart, horizontal-bar chart, and pie chart cleanly', async () => {
    const user = userEvent.setup();
    const lineSource = JSON.stringify({
      type: 'line',
      title: '双端活跃',
      unit: '%',
      categories: ['周一', '周二'],
      series: [
        { name: 'Web', values: [42, 68] },
        { name: 'Desktop', values: [30, 52] },
      ],
    });

    const { rerender } = render(<RichBlockView language="dontskb-chart" source={lineSource} />);
    expect(screen.getByText('Web')).toBeInTheDocument();
    expect(screen.getByText('Desktop')).toBeInTheDocument();

    const point = screen.getByRole('button', { name: '周二 · Desktop: 52%' });
    fireEvent.focus(point);
    expect(screen.getByRole('status')).toHaveTextContent('周二');
    expect(screen.getByRole('status')).toHaveTextContent('Desktop');
    expect(screen.getByRole('status')).toHaveTextContent('52%');

    const hbarSource = JSON.stringify({
      type: 'horizontal-bar',
      title: '模块耗时',
      unit: 'ms',
      data: [
        { label: '解析', value: 18 },
        { label: '渲染', value: 32 },
      ],
    });
    rerender(<RichBlockView language="dontskb-chart" source={hbarSource} />);
    expect(screen.getByRole('img', { name: '模块耗时 横向条形图' })).toBeInTheDocument();
    fireEvent.focus(screen.getByRole('button', { name: '渲染: 32 ms' }));
    expect(screen.getByRole('status')).toHaveTextContent('32 ms');

    const pieSource = JSON.stringify({
      type: 'pie',
      title: '知识库构成',
      data: [
        { label: '技术笔记', value: 75 },
        { label: '阅读摘录', value: 25 },
      ],
    });
    rerender(<RichBlockView language="dontskb-chart" source={pieSource} />);
    expect(screen.getByRole('img', { name: '知识库构成 饼图' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '数据表' }));
    expect(screen.getByRole('columnheader', { name: '占比' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('75.0%');

    // Single-slice 100% pie edge case renders a <circle> cleanly
    await user.click(screen.getByRole('radio', { name: '图表' }));
    const singlePieSource = JSON.stringify({
      type: 'pie',
      title: '单一占比',
      data: [{ label: '全部', value: 100 }],
    });
    rerender(<RichBlockView language="dontskb-chart" source={singlePieSource} />);
    expect(screen.getByRole('button', { name: '全部: 100 (100%)' })).toBeInTheDocument();
  });

  it('renders metrics grid with container-query columns, subgrid tracks, and non-squeezing wrapped delta badges', () => {
    const source = JSON.stringify({
      title: '核心指标',
      subtitle: '本周统计',
      columns: 3,
      items: [
        {
          label: '架构与参数规模',
          value: 'DS 552B vs M4 2.74T',
          delta: '激活参数：8B/16B vs 66B',
          trend: 'neutral',
          note: '两者均采用 MoE，支持约 1M 上下文',
        },
        { label: '总文档', value: 1280, delta: '+14%', trend: 'up', note: '较上周新增 160 篇' },
        { label: '待整理', value: '18 条', delta: '-4', trend: 'down' },
      ],
    });

    const { container } = render(<RichBlockView language="dontskb-metrics" source={source} />);

    expect(screen.getByRole('heading', { name: '核心指标' })).toBeInTheDocument();
    expect(screen.getByText('1,280')).toHaveClass('tabular-nums');
    const grid = container.querySelector('[data-columns="3"][data-row-tracks="4"]');
    expect(grid).not.toBeNull();
    expect(grid?.parentElement).toHaveClass('@container');
    expect(grid).toHaveClass('@[460px]:grid-cols-2', '@[720px]:grid-cols-3');

    const upBadge = screen.getByText('+14%').closest('[data-trend="up"]');
    const downBadge = screen.getByText('-4').closest('[data-trend="down"]');
    const neutralBadge = screen.getByText('激活参数：8B/16B vs 66B').closest('[data-trend="neutral"]');
    expect(upBadge).toHaveClass('text-kb-success', 'max-w-full');
    expect(upBadge).not.toHaveClass('shrink-0');
    expect(downBadge).toHaveClass('text-kb-danger');
    expect(neutralBadge).toHaveClass('text-kb-fg-muted');
    expect(screen.getByText('较上周新增 160 篇')).toBeInTheDocument();

    const firstCard = screen.getByText('架构与参数规模').closest('article');
    expect(firstCard).toHaveClass('grid-rows-subgrid', 'row-span-4', '@container/metric-card', 'min-w-0');
  });

  it('renders vertical timeline with done, active, and upcoming status markers', () => {
    const source = JSON.stringify({
      title: '里程碑路线',
      items: [
        { time: 'Day 1', title: '定义契约', summary: '统一 JSON schema', tag: '已完成', status: 'done' },
        { time: 'Day 2', title: '实现视图', summary: '构建响应式组件', tag: '进行中', status: 'active' },
        { time: 'Day 3', title: '集成验收', tag: '计划中', status: 'upcoming' },
      ],
    });

    const { container } = render(<RichBlockView language="dontskb-timeline" source={source} />);

    expect(screen.getByRole('heading', { name: '里程碑路线' })).toBeInTheDocument();
    expect(container.querySelector('li[data-status="done"]')).toBeInTheDocument();
    expect(container.querySelector('li[data-status="active"]')).toBeInTheDocument();
    expect(container.querySelector('li[data-status="upcoming"]')).toBeInTheDocument();
    expect(screen.getByText('Day 2')).toBeInTheDocument();
    expect(screen.getByText('构建响应式组件')).toBeInTheDocument();
  });

  it('renders accessible tabs and switches panels on click and keyboard navigation', async () => {
    const user = userEvent.setup();
    const source = JSON.stringify({
      title: '方案对比',
      tabs: [
        {
          label: '方案 A',
          summary: '轻量暖纸风格，低认知负担',
          body: '适合长时间阅读与整理知识。',
          items: ['零闪烁 SVG', '支持表格切换'],
        },
        {
          label: '方案 B',
          summary: '高密度数据视图',
          items: ['多指标并排', '键盘可访问'],
        },
      ],
    });

    render(<RichBlockView language="dontskb-tabs" source={source} />);

    expect(screen.getByRole('tablist')).toBeInTheDocument();
    const tabA = screen.getByRole('tab', { name: '方案 A' });
    const tabB = screen.getByRole('tab', { name: '方案 B' });

    expect(tabA).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('轻量暖纸风格，低认知负担');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('适合长时间阅读与整理知识。');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('零闪烁 SVG');

    await user.click(tabB);
    expect(tabB).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('高密度数据视图');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('键盘可访问');

    tabB.focus();
    await user.keyboard('{ArrowLeft}');
    expect(tabA).toHaveAttribute('aria-selected', 'true');
  });

  it('handles streaming incomplete JSON calmly and distinguishes truncated vs invalid JSON when settled', () => {
    const partial = '{"type":"bar","data":[{"label":"Q1"';
    const { container, rerender } = render(<RichBlockView language="dontskb-chart" source={partial} streaming />);

    expect(screen.getByRole('status')).toHaveTextContent('正在生成图表内容');
    expect(screen.queryByText(/格式暂无法渲染/)).not.toBeInTheDocument();

    rerender(<RichBlockView language="dontskb-chart" source={partial} streaming={false} />);
    expect(screen.getByText(/图表格式暂无法渲染：内容未完整输出（可能被截断）/)).toBeInTheDocument();
    expect(screen.getByText(/结构化块在生成末尾中断/)).toBeInTheDocument();
    expect(screen.getByText(/需要 JSON 对象/)).toBeInTheDocument();
    expect(container.querySelector('[data-rich-block-error="truncated"]')).toBeInTheDocument();
    expect(document.querySelector('pre')).toHaveTextContent(partial);

    // Truncated mid-string timeline JSON (e.g. model_output_limit cutoff)
    const truncatedTimeline = '{"title":"规划","items":[{"time": "20';
    rerender(<RichBlockView language="dontskb-timeline" source={truncatedTimeline} streaming={false} />);
    expect(screen.getByText(/时间线格式暂无法渲染：内容未完整输出（可能被截断）/)).toBeInTheDocument();
    expect(container.querySelector('[data-rich-block-error="truncated"]')).toBeInTheDocument();

    // Balanced but syntactically invalid JSON keeps normal invalid error messaging
    const badSyntax = '{"items": [1, 2,]}';
    rerender(<RichBlockView language="dontskb-timeline" source={badSyntax} streaming={false} />);
    expect(screen.getByText(/时间线格式暂无法渲染：JSON 语法无效，无法解析/)).toBeInTheDocument();
    expect(container.querySelector('[data-rich-block-error="invalid"]')).toBeInTheDocument();
  });

  it('escapes HTML-like strings safely as text without dangerouslySetInnerHTML', () => {
    const source = JSON.stringify({
      title: '<script>alert("xss")</script>',
      items: [{ label: '<img src=x onerror=alert(1)>', value: '100' }],
    });

    const { container } = render(<RichBlockView language="dontskb-metrics" source={source} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<script>alert("xss")</script>')).toBeInTheDocument();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  });
});
