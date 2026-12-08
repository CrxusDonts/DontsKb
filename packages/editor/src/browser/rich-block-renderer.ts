import {
  type ChartBlockData,
  type ChartBlockMultiData,
  type MetricsBlockData,
  type MindMapBlockData,
  type MindMapNode,
  parseRichBlock,
  resolveMetricsPreferredColumns,
  richBlockKindLabel,
  type TabsBlockData,
  type TimelineBlockData,
} from '../rich-blocks';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHART_PALETTE: readonly string[] = ['#c4573a', '#3b6ea5', '#2c6e49', '#b35c0e', '#7945a0', '#66635c'];

export interface RenderRichBlockOptions {
  chartPalette?: readonly string[];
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

function renderChartSvg(data: ChartBlockData, readout: HTMLElement, palette: readonly string[]): SVGSVGElement {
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
      const color = palette[index % palette.length]!;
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
          fill: palette[index % palette.length]!,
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
        fill: palette[index % palette.length]!,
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
      const color = palette[sIdx % palette.length]!;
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
      const color = palette[sIdx % palette.length]!;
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

function renderChartBlock(data: ChartBlockData, palette: readonly string[]): HTMLElement {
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
      dot.style.backgroundColor = palette[idx % palette.length]!;
      item.append(dot, el('span', undefined, entry.name));
      legend.append(item);
    });
    body.append(legend);
  }

  const stage = el('div', 'rich-chart-stage');
  const readout = el('p', 'rich-chart-readout', '悬停或聚焦图表元素查看数值');
  const svg = renderChartSvg(data, readout, palette);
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

  const hasDelta = data.items.some(item => Boolean(item.delta));
  const hasNote = data.items.some(item => Boolean(item.note));
  const rowTracks = 2 + (hasDelta ? 1 : 0) + (hasNote ? 1 : 0);

  const container = el('div', 'rich-metrics-container');
  const grid = el('div', 'rich-metrics-grid');
  grid.setAttribute('data-columns', String(resolveMetricsPreferredColumns(data)));
  grid.setAttribute('data-row-tracks', String(rowTracks));

  for (const item of data.items) {
    const card = el('article', 'rich-metric-card');
    const label = el('div', 'rich-metric-label', item.label);
    label.style.gridRow = '1';
    card.append(label);

    const valText = typeof item.value === 'number' ? formatNumber(item.value) : item.value;
    const value = el('div', 'rich-metric-value', valText);
    value.style.gridRow = '2';
    card.append(value);

    if (item.delta) {
      const badge = el('span', `rich-metric-delta is-${item.trend ?? 'neutral'}`, item.delta);
      badge.style.gridRow = '3';
      card.append(badge);
    }

    if (item.note) {
      const note = el('p', 'rich-metric-note', item.note);
      note.style.gridRow = String(hasDelta ? 4 : 3);
      card.append(note);
    }

    grid.append(card);
  }
  container.append(grid);
  body.append(container);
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

function renderMindMapFallbackNode(node: MindMapNode): HTMLLIElement {
  const li = el('li');
  li.append(el('span', undefined, node.text));
  if (node.note) {
    li.append(el('p', 'rich-tab-summary', node.note));
  }
  if (node.children.length > 0) {
    const ul = el('ul', 'rich-tab-items');
    for (const child of node.children) ul.append(renderMindMapFallbackNode(child));
    li.append(ul);
  }
  return li;
}

function renderMindMapFallbackBlock(data: MindMapBlockData): HTMLElement {
  const body = el('div', 'rich-block-body rich-mindmap-fallback');
  body.append(buildHeader(richBlockKindLabel('dontskb-mindmap'), data.root.text, data.root.note));
  if (data.root.children.length > 0) {
    const ul = el('ul', 'rich-tab-items');
    for (const child of data.root.children) ul.append(renderMindMapFallbackNode(child));
    body.append(ul);
  }
  return body;
}

export function renderRichBlockElement(
  language: string,
  source: string,
  options?: RenderRichBlockOptions,
): {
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
  const palette = options?.chartPalette?.length ? options.chartPalette : CHART_PALETTE;
  switch (parsed.language) {
    case 'dontskb-chart':
      return { ok: true, element: renderChartBlock(parsed.data, palette) };
    case 'dontskb-metrics':
      return { ok: true, element: renderMetricsBlock(parsed.data) };
    case 'dontskb-timeline':
      return { ok: true, element: renderTimelineBlock(parsed.data) };
    case 'dontskb-tabs':
      return { ok: true, element: renderTabsBlock(parsed.data) };
    case 'dontskb-mindmap':
      return { ok: true, element: renderMindMapFallbackBlock(parsed.data) };
  }
}
