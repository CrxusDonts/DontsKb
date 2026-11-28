export const DONTSKB_RICH_BLOCK_LANGUAGES = [
  'dontskb-chart',
  'dontskb-metrics',
  'dontskb-timeline',
  'dontskb-tabs',
] as const;

export type DontskbRichBlockLanguage = (typeof DONTSKB_RICH_BLOCK_LANGUAGES)[number];
export type ChartType = 'bar' | 'horizontal-bar' | 'line' | 'pie';
export type MetricTrend = 'up' | 'down' | 'neutral';
export type TimelineStatus = 'done' | 'active' | 'upcoming';

export interface ChartDatum {
  label: string;
  value: number;
  note?: string;
}

export interface ChartSeries {
  name: string;
  values: number[];
}

export interface ChartBlockSingleData {
  type: ChartType;
  title?: string;
  subtitle?: string;
  unit?: string;
  data: ChartDatum[];
}

export interface ChartBlockMultiData {
  type: 'bar' | 'line';
  title?: string;
  subtitle?: string;
  unit?: string;
  categories: string[];
  series: ChartSeries[];
}

export type ChartBlockData = ChartBlockSingleData | ChartBlockMultiData;

export interface MetricItem {
  label: string;
  value: string | number;
  delta?: string;
  trend?: MetricTrend;
  note?: string;
}

export interface MetricsBlockData {
  title?: string;
  subtitle?: string;
  columns?: 2 | 3 | 4;
  items: MetricItem[];
}

export interface TimelineItem {
  time?: string;
  title: string;
  summary?: string;
  tag?: string;
  status?: TimelineStatus;
}

export interface TimelineBlockData {
  title?: string;
  subtitle?: string;
  items: TimelineItem[];
}

export interface TabItem {
  label: string;
  summary?: string;
  items?: string[];
  body?: string;
}

export interface TabsBlockData {
  title?: string;
  tabs: TabItem[];
}

export type ParsedRichBlock =
  | { ok: true; language: 'dontskb-chart'; data: ChartBlockData }
  | { ok: true; language: 'dontskb-metrics'; data: MetricsBlockData }
  | { ok: true; language: 'dontskb-timeline'; data: TimelineBlockData }
  | { ok: true; language: 'dontskb-tabs'; data: TabsBlockData }
  | { ok: false; language: string; error: string };

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHART_PALETTE = ['#c4573a', '#3b6ea5', '#2c6e49', '#b35c0e', '#7945a0', '#66635c'];

const RICH_BLOCK_LABELS: Record<DontskbRichBlockLanguage, string> = {
  'dontskb-chart': '图表',
  'dontskb-metrics': '指标卡',
  'dontskb-timeline': '时间线',
  'dontskb-tabs': '分栏视图',
};

function normalizeLanguage(lang: string | null | undefined): string {
  return typeof lang === 'string' ? lang.trim().toLowerCase() : '';
}

export function isDontskbRichBlockLanguage(lang: string | null | undefined): lang is DontskbRichBlockLanguage {
  return (DONTSKB_RICH_BLOCK_LANGUAGES as readonly string[]).includes(normalizeLanguage(lang));
}

export function richBlockKindLabel(lang: string | null | undefined): string {
  const normalized = normalizeLanguage(lang);
  return isDontskbRichBlockLanguage(normalized) ? RICH_BLOCK_LABELS[normalized] : '结构化视图';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNonEmptyString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function requireNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function fail(language: string, error: string): ParsedRichBlock {
  return { ok: false, language, error };
}

function parseChartBlock(raw: Record<string, unknown>): ParsedRichBlock {
  const language = 'dontskb-chart';
  const type = raw.type;
  if (type !== 'bar' && type !== 'horizontal-bar' && type !== 'line' && type !== 'pie') {
    return fail(language, 'chart.type 必须是 bar、horizontal-bar、line 或 pie');
  }
  const title = optionalNonEmptyString(raw.title);
  if (title === null) return fail(language, 'chart.title 必须是字符串');
  const subtitle = optionalNonEmptyString(raw.subtitle);
  if (subtitle === null) return fail(language, 'chart.subtitle 必须是字符串');
  const unit = optionalNonEmptyString(raw.unit);
  if (unit === null) return fail(language, 'chart.unit 必须是字符串');

  const hasSingle = raw.data !== undefined;
  const hasMulti = raw.categories !== undefined || raw.series !== undefined;
  if (hasSingle && hasMulti) {
    return fail(language, 'chart 不能同时指定 data 与 categories/series');
  }

  if (hasSingle) {
    if (!Array.isArray(raw.data) || raw.data.length < 1 || raw.data.length > 24) {
      return fail(language, 'chart.data 必须是包含 1 到 24 个数据项的数组');
    }
    const items: ChartDatum[] = [];
    for (const item of raw.data) {
      if (!isPlainObject(item)) return fail(language, 'chart.data 中的每一项都必须是对象');
      const label = requireNonEmptyString(item.label);
      if (!label) return fail(language, 'chart.data 每项都需要非空 label');
      if (!isFiniteNumber(item.value)) return fail(language, 'chart.data 每项的 value 都必须是有限数字');
      if (type === 'pie' && item.value < 0) return fail(language, '饼图数据项的 value 不能为负数');
      const note = optionalNonEmptyString(item.note);
      if (note === null) return fail(language, 'chart.data.note 必须是字符串');
      items.push({ label, value: item.value, ...(note ? { note } : {}) });
    }
    if (type === 'pie' && items.reduce((sum, item) => sum + item.value, 0) <= 0) {
      return fail(language, '饼图数据总和必须大于 0');
    }
    return {
      ok: true,
      language,
      data: {
        type,
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        ...(unit ? { unit } : {}),
        data: items,
      },
    };
  }

  if (hasMulti) {
    if (type !== 'bar' && type !== 'line') {
      return fail(language, '仅 bar 与 line 图表支持多系列 categories + series');
    }
    if (!Array.isArray(raw.categories) || raw.categories.length < 1 || raw.categories.length > 24) {
      return fail(language, 'chart.categories 必须是包含 1 到 24 个分类的数组');
    }
    const categories: string[] = [];
    for (const cat of raw.categories) {
      const label = requireNonEmptyString(cat);
      if (!label) return fail(language, 'chart.categories 每项都必须是非空字符串');
      categories.push(label);
    }
    if (!Array.isArray(raw.series) || raw.series.length < 1 || raw.series.length > 6) {
      return fail(language, 'chart.series 必须是包含 1 到 6 个系列的数组');
    }
    const series: ChartSeries[] = [];
    for (const entry of raw.series) {
      if (!isPlainObject(entry)) return fail(language, 'chart.series 每项都必须是对象');
      const name = requireNonEmptyString(entry.name);
      if (!name) return fail(language, 'chart.series 每项都需要非空 name');
      if (!Array.isArray(entry.values) || entry.values.length !== categories.length) {
        return fail(language, 'chart.series.values 长度必须与 categories 一致');
      }
      if (!entry.values.every(isFiniteNumber)) {
        return fail(language, 'chart.series.values 中的所有值都必须是有限数字');
      }
      series.push({ name, values: [...entry.values] });
    }
    return {
      ok: true,
      language,
      data: {
        type,
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        ...(unit ? { unit } : {}),
        categories,
        series,
      },
    };
  }

  return fail(language, 'chart 需要提供 data 或 categories + series');
}

function parseMetricsBlock(raw: Record<string, unknown>): ParsedRichBlock {
  const language = 'dontskb-metrics';
  const title = optionalNonEmptyString(raw.title);
  if (title === null) return fail(language, 'metrics.title 必须是字符串');
  const subtitle = optionalNonEmptyString(raw.subtitle);
  if (subtitle === null) return fail(language, 'metrics.subtitle 必须是字符串');
  let columns: 2 | 3 | 4 | undefined;
  if (raw.columns !== undefined) {
    if (raw.columns !== 2 && raw.columns !== 3 && raw.columns !== 4) {
      return fail(language, 'metrics.columns 仅支持 2、3 或 4');
    }
    columns = raw.columns;
  }
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 12) {
    return fail(language, 'metrics.items 必须是包含 1 到 12 个指标的数组');
  }
  const items: MetricItem[] = [];
  for (const item of raw.items) {
    if (!isPlainObject(item)) return fail(language, 'metrics.items 每项都必须是对象');
    const label = requireNonEmptyString(item.label);
    if (!label) return fail(language, 'metrics.items 每项都需要非空 label');
    let value: string | number;
    if (isFiniteNumber(item.value)) {
      value = item.value;
    } else {
      const strValue = requireNonEmptyString(item.value);
      if (!strValue) return fail(language, 'metrics.items 每项都需要有效 value');
      value = strValue;
    }
    const delta = optionalNonEmptyString(item.delta);
    if (delta === null) return fail(language, 'metrics.items.delta 必须是字符串');
    let trend: MetricTrend | undefined;
    if (item.trend !== undefined) {
      if (item.trend !== 'up' && item.trend !== 'down' && item.trend !== 'neutral') {
        return fail(language, 'metrics.items.trend 仅支持 up、down 或 neutral');
      }
      trend = item.trend;
    }
    const note = optionalNonEmptyString(item.note);
    if (note === null) return fail(language, 'metrics.items.note 必须是字符串');
    items.push({
      label,
      value,
      ...(delta ? { delta } : {}),
      ...(trend ? { trend } : {}),
      ...(note ? { note } : {}),
    });
  }
  return {
    ok: true,
    language,
    data: {
      ...(title ? { title } : {}),
      ...(subtitle ? { subtitle } : {}),
      ...(columns ? { columns } : {}),
      items,
    },
  };
}

function parseTimelineBlock(raw: Record<string, unknown>): ParsedRichBlock {
  const language = 'dontskb-timeline';
  const title = optionalNonEmptyString(raw.title);
  if (title === null) return fail(language, 'timeline.title 必须是字符串');
  const subtitle = optionalNonEmptyString(raw.subtitle);
  if (subtitle === null) return fail(language, 'timeline.subtitle 必须是字符串');
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 20) {
    return fail(language, 'timeline.items 必须是包含 1 到 20 个节点的数组');
  }
  const items: TimelineItem[] = [];
  for (const item of raw.items) {
    if (!isPlainObject(item)) return fail(language, 'timeline.items 每项都必须是对象');
    const itemTitle = requireNonEmptyString(item.title);
    if (!itemTitle) return fail(language, 'timeline.items 每项都需要非空 title');
    const time = optionalNonEmptyString(item.time);
    if (time === null) return fail(language, 'timeline.items.time 必须是字符串');
    const summary = optionalNonEmptyString(item.summary);
    if (summary === null) return fail(language, 'timeline.items.summary 必须是字符串');
    const tag = optionalNonEmptyString(item.tag);
    if (tag === null) return fail(language, 'timeline.items.tag 必须是字符串');
    let status: TimelineStatus | undefined;
    if (item.status !== undefined) {
      if (item.status !== 'done' && item.status !== 'active' && item.status !== 'upcoming') {
        return fail(language, 'timeline.items.status 仅支持 done、active 或 upcoming');
      }
      status = item.status;
    }
    items.push({
      ...(time ? { time } : {}),
      title: itemTitle,
      ...(summary ? { summary } : {}),
      ...(tag ? { tag } : {}),
      ...(status ? { status } : {}),
    });
  }
  return {
    ok: true,
    language,
    data: {
      ...(title ? { title } : {}),
      ...(subtitle ? { subtitle } : {}),
      items,
    },
  };
}

function parseTabsBlock(raw: Record<string, unknown>): ParsedRichBlock {
  const language = 'dontskb-tabs';
  const title = optionalNonEmptyString(raw.title);
  if (title === null) return fail(language, 'tabs.title 必须是字符串');
  if (!Array.isArray(raw.tabs) || raw.tabs.length < 1 || raw.tabs.length > 8) {
    return fail(language, 'tabs.tabs 必须是包含 1 到 8 个分栏的数组');
  }
  const tabs: TabItem[] = [];
  for (const tab of raw.tabs) {
    if (!isPlainObject(tab)) return fail(language, 'tabs.tabs 每项都必须是对象');
    const label = requireNonEmptyString(tab.label);
    if (!label) return fail(language, 'tabs.tabs 每项都需要非空 label');
    const summary = optionalNonEmptyString(tab.summary);
    if (summary === null) return fail(language, 'tabs.tabs.summary 必须是字符串');
    const body = optionalNonEmptyString(tab.body);
    if (body === null) return fail(language, 'tabs.tabs.body 必须是字符串');
    let items: string[] | undefined;
    if (tab.items !== undefined) {
      if (!Array.isArray(tab.items)) return fail(language, 'tabs.tabs.items 必须是字符串数组');
      const parsedItems: string[] = [];
      for (const entry of tab.items) {
        const text = requireNonEmptyString(entry);
        if (!text) return fail(language, 'tabs.tabs.items 每项都必须是非空字符串');
        parsedItems.push(text);
      }
      items = parsedItems;
    }
    tabs.push({
      label,
      ...(summary ? { summary } : {}),
      ...(items ? { items } : {}),
      ...(body ? { body } : {}),
    });
  }
  return {
    ok: true,
    language,
    data: {
      ...(title ? { title } : {}),
      tabs,
    },
  };
}

export function parseRichBlock(lang: string, source: string): ParsedRichBlock {
  const normalizedLang = normalizeLanguage(lang);
  if (!isDontskbRichBlockLanguage(normalizedLang)) {
    return fail(normalizedLang, '不支持的可视化块语言');
  }
  const trimmed = source.trim();
  if (!trimmed) {
    return fail(normalizedLang, '内容为空，无法渲染');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return fail(normalizedLang, 'JSON 语法无效，无法解析');
  }
  if (!isPlainObject(parsed)) {
    return fail(normalizedLang, '根节点必须是 JSON 对象');
  }
  switch (normalizedLang) {
    case 'dontskb-chart':
      return parseChartBlock(parsed);
    case 'dontskb-metrics':
      return parseMetricsBlock(parsed);
    case 'dontskb-timeline':
      return parseTimelineBlock(parsed);
    case 'dontskb-tabs':
      return parseTabsBlock(parsed);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatWithUnit(value: number, unit?: string): string {
  const base = formatNumber(value);
  return unit ? `${base} ${unit}` : base;
}

function truncateLabel(value: string, max = 12): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : value;
}

function buildHeader(kindLabel: string, title?: string, subtitle?: string): HTMLElement {
  const header = el('div', 'rich-block-header');
  const titleWrap = el('div', 'rich-block-title-wrap');
  titleWrap.append(el('span', 'rich-block-badge', kindLabel));
  if (title) titleWrap.append(el('h3', 'rich-block-title', title));
  header.append(titleWrap);
  if (subtitle) header.append(el('p', 'rich-block-subtitle', subtitle));
  return header;
}

function isMultiChart(data: ChartBlockData): data is ChartBlockMultiData {
  return 'categories' in data && 'series' in data;
}

function renderChartSvg(data: ChartBlockData, readout: HTMLElement): SVGSVGElement {
  const unit = data.unit;
  if (data.type === 'pie' && !isMultiChart(data)) {
    const svg = svgEl('svg', {
      viewBox: '0 0 420 230',
      class: 'rich-chart-svg',
      role: 'img',
      'aria-label': data.title ?? '饼图',
    });
    const total = data.data.reduce((sum, d) => sum + d.value, 0);
    const cx = 115;
    const cy = 115;
    const r = 82;
    const innerR = 44;
    let angle = -Math.PI / 2;

    data.data.forEach((item, index) => {
      const share = total > 0 ? item.value / total : 0;
      const sweep = share * Math.PI * 2;
      const color = CHART_PALETTE[index % CHART_PALETTE.length]!;
      const labelText = `${item.label}：${formatWithUnit(item.value, unit)} (${(share * 100).toFixed(1)}%)`;

      if (share >= 0.9999) {
        const circle = svgEl('circle', {
          cx,
          cy,
          r,
          fill: color,
          class: 'rich-chart-slice',
          tabindex: 0,
        });
        circle.append(svgEl('title', {}, labelText));
        circle.addEventListener('mouseenter', () => {
          readout.textContent = labelText;
        });
        circle.addEventListener('focus', () => {
          readout.textContent = labelText;
        });
        svg.append(circle);
      } else if (sweep > 0.001) {
        const end = angle + sweep;
        const x1 = cx + r * Math.cos(angle);
        const y1 = cy + r * Math.sin(angle);
        const x2 = cx + r * Math.cos(end);
        const y2 = cy + r * Math.sin(end);
        const large = sweep > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
        const path = svgEl('path', {
          d,
          fill: color,
          stroke: 'var(--kb-surface, var(--surface))',
          'stroke-width': 2,
          class: 'rich-chart-slice',
          tabindex: 0,
        });
        path.append(svgEl('title', {}, labelText));
        path.addEventListener('mouseenter', () => {
          readout.textContent = labelText;
        });
        path.addEventListener('focus', () => {
          readout.textContent = labelText;
        });
        svg.append(path);
      }
      angle += sweep;
    });

    svg.append(
      svgEl('circle', {
        cx,
        cy,
        r: innerR,
        fill: 'var(--kb-surface, var(--surface))',
      }),
    );
    svg.append(
      svgEl(
        'text',
        {
          x: cx,
          y: cy - 3,
          'text-anchor': 'middle',
          class: 'rich-chart-pie-total',
        },
        formatNumber(total),
      ),
    );
    svg.append(
      svgEl(
        'text',
        {
          x: cx,
          y: cy + 15,
          'text-anchor': 'middle',
          class: 'rich-chart-axis-label',
        },
        unit ?? '总计',
      ),
    );

    data.data.slice(0, 8).forEach((item, index) => {
      const y = 32 + index * 24;
      const pct = ((item.value / total) * 100).toFixed(1);
      svg.append(
        svgEl('rect', {
          x: 228,
          y: y - 9,
          width: 10,
          height: 10,
          rx: 3,
          fill: CHART_PALETTE[index % CHART_PALETTE.length]!,
        }),
      );
      svg.append(
        svgEl(
          'text',
          { x: 244, y, class: 'rich-chart-legend-text' },
          `${truncateLabel(item.label, 10)} · ${formatNumber(item.value)} (${pct}%)`,
        ),
      );
    });
    return svg;
  }

  if (data.type === 'horizontal-bar' && !isMultiChart(data)) {
    const items = data.data;
    const height = Math.max(120, 28 + items.length * 38);
    const leftPad = 128;
    const rightPad = 86;
    const width = 640;
    const plotW = width - leftPad - rightPad;
    const maxVal = Math.max(1, ...items.map(item => Math.max(0, item.value)));
    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'rich-chart-svg',
      role: 'img',
      'aria-label': data.title ?? '横向柱状图',
    });

    items.forEach((item, index) => {
      const y = 18 + index * 38;
      const barW = Math.max(4, (Math.max(0, item.value) / maxVal) * plotW);
      const labelText = `${item.label}：${formatWithUnit(item.value, unit)}${item.note ? `（${item.note}）` : ''}`;

      svg.append(
        svgEl(
          'text',
          {
            x: leftPad - 10,
            y: y + 16,
            'text-anchor': 'end',
            class: 'rich-chart-axis-label',
          },
          truncateLabel(item.label, 14),
        ),
      );
      svg.append(
        svgEl('rect', {
          x: leftPad,
          y: y + 4,
          width: plotW,
          height: 18,
          rx: 5,
          fill: 'var(--kb-subtle, var(--code))',
        }),
      );
      const bar = svgEl('rect', {
        x: leftPad,
        y: y + 4,
        width: barW.toFixed(2),
        height: 18,
        rx: 5,
        fill: CHART_PALETTE[index % CHART_PALETTE.length]!,
        class: 'rich-chart-bar',
        tabindex: 0,
      });
      bar.append(svgEl('title', {}, labelText));
      bar.addEventListener('mouseenter', () => {
        readout.textContent = labelText;
      });
      bar.addEventListener('focus', () => {
        readout.textContent = labelText;
      });
      svg.append(bar);
      svg.append(
        svgEl(
          'text',
          {
            x: leftPad + plotW + 10,
            y: y + 17,
            class: 'rich-chart-value-label',
          },
          formatWithUnit(item.value, unit),
        ),
      );
    });
    return svg;
  }

  const categories = isMultiChart(data) ? data.categories : data.data.map(item => item.label);
  const series = isMultiChart(data)
    ? data.series
    : [{ name: data.title ?? '数值', values: data.data.map(item => item.value) }];
  const allValues = series.flatMap(entry => entry.values);
  const minVal = Math.min(0, ...allValues);
  const maxVal = Math.max(1, ...allValues);
  const span = maxVal - minVal || 1;
  const width = 640;
  const height = 270;
  const padL = 58;
  const padR = 20;
  const padT = 22;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const yFor = (val: number) => padT + ((maxVal - val) / span) * plotH;
  const zeroY = yFor(0);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'rich-chart-svg',
    role: 'img',
    'aria-label': data.title ?? (data.type === 'line' ? '折线图' : '柱状图'),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const val = minVal + (span * tick) / 4;
    const y = yFor(val);
    svg.append(
      svgEl('line', {
        x1: padL,
        y1: y.toFixed(1),
        x2: width - padR,
        y2: y.toFixed(1),
        class: 'rich-chart-gridline',
      }),
    );
    svg.append(
      svgEl(
        'text',
        {
          x: padL - 8,
          y: (y + 4).toFixed(1),
          'text-anchor': 'end',
          class: 'rich-chart-axis-label',
        },
        formatNumber(Number(val.toFixed(2))),
      ),
    );
  }

  const slotW = plotW / Math.max(1, categories.length);
  categories.forEach((cat, idx) => {
    const x = padL + slotW * idx + slotW / 2;
    svg.append(
      svgEl(
        'text',
        {
          x: x.toFixed(1),
          y: height - 16,
          'text-anchor': 'middle',
          class: 'rich-chart-axis-label',
        },
        truncateLabel(cat, 10),
      ),
    );
  });

  if (data.type === 'line') {
    series.forEach((entry, sIdx) => {
      const color = CHART_PALETTE[sIdx % CHART_PALETTE.length]!;
      const points = entry.values.map((val, cIdx) => {
        const x = padL + slotW * cIdx + slotW / 2;
        const y = yFor(val);
        return { x, y, val, cat: categories[cIdx]! };
      });
      svg.append(
        svgEl('polyline', {
          fill: 'none',
          stroke: color,
          'stroke-width': 2.5,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          points: points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
        }),
      );
      for (const point of points) {
        const tip = `${entry.name} · ${point.cat}：${formatWithUnit(point.val, unit)}`;
        const dot = svgEl('circle', {
          cx: point.x.toFixed(1),
          cy: point.y.toFixed(1),
          r: 4.5,
          fill: color,
          stroke: 'var(--kb-surface, var(--surface))',
          'stroke-width': 2,
          class: 'rich-chart-point',
          tabindex: 0,
        });
        dot.append(svgEl('title', {}, tip));
        dot.addEventListener('mouseenter', () => {
          readout.textContent = tip;
        });
        dot.addEventListener('focus', () => {
          readout.textContent = tip;
        });
        svg.append(dot);
      }
    });
  } else {
    const groupW = Math.min(slotW * 0.72, series.length * 36);
    const barW = Math.max(6, groupW / Math.max(1, series.length) - 3);
    series.forEach((entry, sIdx) => {
      const color = CHART_PALETTE[sIdx % CHART_PALETTE.length]!;
      entry.values.forEach((val, cIdx) => {
        const groupStart = padL + slotW * cIdx + (slotW - groupW) / 2;
        const x = groupStart + sIdx * (barW + 3);
        const yVal = yFor(val);
        const barTop = Math.min(yVal, zeroY);
        const barH = Math.max(2, Math.abs(zeroY - yVal));
        const tip = `${series.length > 1 ? `${entry.name} · ` : ''}${categories[cIdx]}：${formatWithUnit(val, unit)}`;
        const rect = svgEl('rect', {
          x: x.toFixed(1),
          y: barTop.toFixed(1),
          width: barW.toFixed(1),
          height: barH.toFixed(1),
          rx: 4,
          fill: color,
          class: 'rich-chart-bar',
          tabindex: 0,
        });
        rect.append(svgEl('title', {}, tip));
        rect.addEventListener('mouseenter', () => {
          readout.textContent = tip;
        });
        rect.addEventListener('focus', () => {
          readout.textContent = tip;
        });
        svg.append(rect);
      });
    });
  }

  return svg;
}

function renderChartTable(data: ChartBlockData): HTMLElement {
  const wrap = el('div', 'table-scroll');
  const table = el('table', 'rich-chart-table');
  const thead = el('thead');
  const headRow = el('tr');
  const unit = data.unit ? ` (${data.unit})` : '';

  if (isMultiChart(data)) {
    headRow.append(el('th', undefined, '分类'));
    for (const s of data.series) {
      headRow.append(el('th', undefined, `${s.name}${unit}`));
    }
    thead.append(headRow);
    const tbody = el('tbody');
    data.categories.forEach((cat, idx) => {
      const row = el('tr');
      row.append(el('td', undefined, cat));
      for (const s of data.series) {
        row.append(el('td', 'rich-num', formatNumber(s.values[idx] ?? 0)));
      }
      tbody.append(row);
    });
    table.append(thead, tbody);
  } else {
    headRow.append(el('th', undefined, '项目'), el('th', undefined, `数值${unit}`));
    if (data.data.some(item => item.note)) headRow.append(el('th', undefined, '说明'));
    thead.append(headRow);
    const tbody = el('tbody');
    const hasNotes = data.data.some(item => item.note);
    for (const item of data.data) {
      const row = el('tr');
      row.append(el('td', undefined, item.label), el('td', 'rich-num', formatNumber(item.value)));
      if (hasNotes) row.append(el('td', undefined, item.note ?? ''));
      tbody.append(row);
    }
    table.append(thead, tbody);
  }

  wrap.append(table);
  return wrap;
}

function renderChartBlock(data: ChartBlockData): HTMLElement {
  const body = el('div', 'rich-block-body rich-chart-block');
  const header = buildHeader(richBlockKindLabel('dontskb-chart'), data.title, data.subtitle);

  const toggle = el('div', 'rich-block-toggle');
  const chartBtn = el('button', 'rich-toggle-btn is-active', '图表');
  chartBtn.type = 'button';
  chartBtn.setAttribute('aria-pressed', 'true');
  const tableBtn = el('button', 'rich-toggle-btn', '数据表');
  tableBtn.type = 'button';
  tableBtn.setAttribute('aria-pressed', 'false');
  toggle.append(chartBtn, tableBtn);
  header.append(toggle);
  body.append(header);

  if (isMultiChart(data)) {
    const legend = el('div', 'rich-chart-legend');
    data.series.forEach((entry, idx) => {
      const item = el('span', 'rich-legend-item');
      const dot = el('span', 'rich-legend-dot');
      dot.style.backgroundColor = CHART_PALETTE[idx % CHART_PALETTE.length]!;
      item.append(dot, el('span', undefined, entry.name));
      legend.append(item);
    });
    body.append(legend);
  }

  const stage = el('div', 'rich-chart-stage');
  const readout = el('p', 'rich-chart-readout', '悬停或聚焦图表元素查看数值');
  const svg = renderChartSvg(data, readout);
  const tableView = renderChartTable(data);
  tableView.hidden = true;
  stage.append(svg, readout, tableView);
  body.append(stage);

  chartBtn.addEventListener('click', () => {
    svg.style.display = '';
    readout.hidden = false;
    tableView.hidden = true;
    chartBtn.classList.add('is-active');
    tableBtn.classList.remove('is-active');
    chartBtn.setAttribute('aria-pressed', 'true');
    tableBtn.setAttribute('aria-pressed', 'false');
  });
  tableBtn.addEventListener('click', () => {
    svg.style.display = 'none';
    readout.hidden = true;
    tableView.hidden = false;
    tableBtn.classList.add('is-active');
    chartBtn.classList.remove('is-active');
    tableBtn.setAttribute('aria-pressed', 'true');
    chartBtn.setAttribute('aria-pressed', 'false');
  });

  return body;
}

function renderMetricsBlock(data: MetricsBlockData): HTMLElement {
  const body = el('div', 'rich-block-body rich-metrics-block');
  body.append(buildHeader(richBlockKindLabel('dontskb-metrics'), data.title, data.subtitle));
  const grid = el('div', 'rich-metrics-grid');
  grid.setAttribute('data-columns', String(data.columns ?? (data.items.length >= 3 ? 3 : 2)));

  for (const item of data.items) {
    const card = el('div', 'rich-metric-card');
    card.append(el('div', 'rich-metric-label', item.label));
    const valueRow = el('div', 'rich-metric-value-row');
    const valText = typeof item.value === 'number' ? formatNumber(item.value) : item.value;
    valueRow.append(el('span', 'rich-metric-value', valText));
    if (item.delta) {
      const badge = el('span', `rich-metric-delta is-${item.trend ?? 'neutral'}`, item.delta);
      valueRow.append(badge);
    }
    card.append(valueRow);
    if (item.note) card.append(el('p', 'rich-metric-note', item.note));
    grid.append(card);
  }
  body.append(grid);
  return body;
}

function renderTimelineBlock(data: TimelineBlockData): HTMLElement {
  const body = el('div', 'rich-block-body rich-timeline-block');
  body.append(buildHeader(richBlockKindLabel('dontskb-timeline'), data.title, data.subtitle));
  const list = el('ol', 'rich-timeline-list');

  for (const item of data.items) {
    const li = el('li', `rich-timeline-item is-${item.status ?? 'upcoming'}`);
    li.append(el('span', 'rich-timeline-dot'));
    const content = el('div', 'rich-timeline-content');
    if (item.time || item.tag) {
      const meta = el('div', 'rich-timeline-meta');
      if (item.time) meta.append(el('span', 'rich-timeline-time', item.time));
      if (item.tag) meta.append(el('span', 'rich-timeline-tag', item.tag));
      content.append(meta);
    }
    content.append(el('h4', 'rich-timeline-title', item.title));
    if (item.summary) content.append(el('p', 'rich-timeline-summary', item.summary));
    li.append(content);
    list.append(li);
  }
  body.append(list);
  return body;
}

let tabsIdCounter = 0;

function renderTabsBlock(data: TabsBlockData): HTMLElement {
  const instanceId = ++tabsIdCounter;
  const body = el('div', 'rich-block-body rich-tabs-block');
  body.append(buildHeader(richBlockKindLabel('dontskb-tabs'), data.title));

  const tablist = el('div', 'rich-tabs-list');
  tablist.setAttribute('role', 'tablist');
  if (data.title) tablist.setAttribute('aria-label', data.title);

  const panelsWrap = el('div', 'rich-tabs-panels');
  const buttons: HTMLButtonElement[] = [];
  const panels: HTMLElement[] = [];

  const activate = (index: number) => {
    buttons.forEach((btn, i) => {
      const active = i === index;
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
      btn.classList.toggle('is-active', active);
    });
    panels.forEach((panel, i) => {
      panel.hidden = i !== index;
    });
  };

  data.tabs.forEach((tab, index) => {
    const tabId = `blog-rich-tab-${instanceId}-${index}`;
    const panelId = `blog-rich-panel-${instanceId}-${index}`;

    const button = el('button', 'rich-tab-btn', tab.label);
    button.type = 'button';
    button.id = tabId;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panelId);
    button.setAttribute('aria-selected', String(index === 0));
    button.tabIndex = index === 0 ? 0 : -1;
    if (index === 0) button.classList.add('is-active');
    button.addEventListener('click', () => activate(index));
    button.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        const next = (index + 1) % buttons.length;
        activate(next);
        buttons[next]?.focus();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const prev = (index - 1 + buttons.length) % buttons.length;
        activate(prev);
        buttons[prev]?.focus();
      }
    });
    buttons.push(button);
    tablist.append(button);

    const panel = el('div', 'rich-tab-panel');
    panel.id = panelId;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabId);
    panel.hidden = index !== 0;
    if (tab.summary) panel.append(el('p', 'rich-tab-summary', tab.summary));
    if (tab.items?.length) {
      const ul = el('ul', 'rich-tab-items');
      for (const item of tab.items) ul.append(el('li', undefined, item));
      panel.append(ul);
    }
    if (tab.body) panel.append(el('p', 'rich-tab-body', tab.body));
    panels.push(panel);
    panelsWrap.append(panel);
  });

  body.append(tablist, panelsWrap);
  return body;
}

export function renderRichBlockElement(language: string, source: string): {
  ok: boolean;
  element: HTMLElement;
  error?: string;
} {
  const parsed = parseRichBlock(language, source);
  if (!parsed.ok) {
    const status = el('p', 'diagram-status', `${richBlockKindLabel(language)}数据无效：${parsed.error}`);
    status.setAttribute('role', 'alert');
    return { ok: false, element: status, error: parsed.error };
  }
  switch (parsed.language) {
    case 'dontskb-chart':
      return { ok: true, element: renderChartBlock(parsed.data) };
    case 'dontskb-metrics':
      return { ok: true, element: renderMetricsBlock(parsed.data) };
    case 'dontskb-timeline':
      return { ok: true, element: renderTimelineBlock(parsed.data) };
    case 'dontskb-tabs':
      return { ok: true, element: renderTabsBlock(parsed.data) };
  }
}
