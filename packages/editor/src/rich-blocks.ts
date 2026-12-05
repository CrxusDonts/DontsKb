import type { EditorBlock } from './content-schema';
import { createBlockId } from './tiptap/block-id';

export const DONTSKB_RICH_BLOCK_LANGUAGES = [
  'dontskb-chart',
  'dontskb-metrics',
  'dontskb-timeline',
  'dontskb-tabs',
  'dontskb-mindmap',
] as const;

export type DontskbRichBlockLanguage = (typeof DONTSKB_RICH_BLOCK_LANGUAGES)[number];

export const MINDMAP_MAX_BYTES = 64 * 1024;
export const MINDMAP_MAX_NODES = 250;
export const MINDMAP_MAX_DEPTH = 10;
export const MINDMAP_MAX_TEXT_LENGTH = 200;
export const MINDMAP_MAX_NOTE_LENGTH = 1000;

export type MindMapLayout = 'right' | 'left' | 'both';

export interface MindMapNode {
  id: string;
  text: string;
  note?: string;
  children: MindMapNode[];
}

export interface MindMapBlockData {
  layout: MindMapLayout;
  root: MindMapNode;
  nodeCount: number;
}

export interface ParseMindMapOptions {
  streaming?: boolean;
}

export type ParseMindMapResult =
  | { ok: true; data: MindMapBlockData }
  | { ok: false; error: string; pending?: boolean };

export type ChartType = 'bar' | 'horizontal-bar' | 'line' | 'pie';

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

export type MetricTrend = 'up' | 'down' | 'neutral';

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

export type TimelineStatus = 'done' | 'active' | 'upcoming';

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
  | { ok: true; language: 'dontskb-mindmap'; data: MindMapBlockData }
  | { ok: false; language: string; error: string; pending?: boolean };

const RICH_BLOCK_LABELS: Record<DontskbRichBlockLanguage, string> = {
  'dontskb-chart': '图表',
  'dontskb-metrics': '指标卡',
  'dontskb-timeline': '时间线',
  'dontskb-tabs': '分栏视图',
  'dontskb-mindmap': '思维导图',
};

const RICH_BLOCK_FORMAT_HINTS: Record<DontskbRichBlockLanguage, string> = {
  'dontskb-chart':
    '需要 JSON 对象：包含 type ("bar" | "horizontal-bar" | "line" | "pie")，以及 data（1-24 项）或 categories + series（1-6 组）。',
  'dontskb-metrics': '需要 JSON 对象：包含 items 数组（1-12 项），每项至少包含 label 与 value。',
  'dontskb-timeline': '需要 JSON 对象：包含 items 数组（1-20 项），每项至少包含 title。',
  'dontskb-tabs': '需要 JSON 对象：包含 tabs 数组（1-8 项），每项至少包含 label。',
  'dontskb-mindmap':
    '使用 Markdown 大纲格式：# 根节点、## 一级分支、- 缩进子节点，紧跟 > 写节点备注；可选头部 ---\\nlayout: right|left|both\\n---。',
};

function normalizeLanguage(lang: string | null | undefined): string {
  return typeof lang === 'string' ? lang.trim().toLowerCase() : '';
}

export function isDontskbRichBlockLanguage(lang: string | null | undefined): lang is DontskbRichBlockLanguage {
  const normalized = normalizeLanguage(lang);
  return (DONTSKB_RICH_BLOCK_LANGUAGES as readonly string[]).includes(normalized);
}

export function richBlockKindLabel(lang: string | null | undefined): string {
  const normalized = normalizeLanguage(lang);
  if (isDontskbRichBlockLanguage(normalized)) {
    return RICH_BLOCK_LABELS[normalized];
  }
  return '结构化视图';
}

export function richBlockFormatHint(lang: string | null | undefined): string {
  const normalized = normalizeLanguage(lang);
  if (isDontskbRichBlockLanguage(normalized)) {
    return RICH_BLOCK_FORMAT_HINTS[normalized];
  }
  return '请确认代码块语言与 JSON 结构符合 DontsKb Rich Block v1 规范。';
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

    const rawValue = item.value;
    let value: string | number;
    if (isFiniteNumber(rawValue)) {
      value = rawValue;
    } else {
      const strValue = requireNonEmptyString(rawValue);
      if (!strValue) return fail(language, 'metrics.items 每项都需要有效 value（字符串或有限数字）');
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

function sanitizeMindMapText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.length > MINDMAP_MAX_TEXT_LENGTH ? collapsed.slice(0, MINDMAP_MAX_TEXT_LENGTH) : collapsed;
}

function sanitizeMindMapNote(lines: string[]): string | undefined {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === '') start += 1;
  while (end > start && lines[end - 1]!.trim() === '') end -= 1;
  if (start >= end) return undefined;
  const joined = lines
    .slice(start, end)
    .map(line => line.trimEnd())
    .join('\n')
    .trim();
  if (!joined) return undefined;
  return joined.length > MINDMAP_MAX_NOTE_LENGTH ? joined.slice(0, MINDMAP_MAX_NOTE_LENGTH) : joined;
}

function measureIndent(prefix: string): number {
  let width = 0;
  for (const ch of prefix) {
    width += ch === '\t' ? 2 : 1;
  }
  return width;
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function mindMapBranchSide(layout: MindMapLayout, index: number, total: number): 'left' | 'right' {
  if (layout === 'right') return 'right';
  if (layout === 'left') return 'left';
  if (total <= 1) return 'right';
  return index < Math.ceil(total / 2) ? 'right' : 'left';
}

interface RawMindMapNode {
  text: string;
  noteLines: string[];
  children: RawMindMapNode[];
  headingLevel?: number;
}

function isStandaloneHtmlComment(trimmed: string): boolean {
  return /^<!--[\s\S]*-->$/.test(trimmed);
}

function isIncompleteStreamingTail(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^#{1,6}$/.test(trimmed)) return true;
  if (/^(?:[-*+]|\d+\.?)$/.test(trimmed)) return true;
  if (/^>$/.test(trimmed)) return true;
  return false;
}

export function parseMindMapMarkdown(source: string, options?: ParseMindMapOptions): ParseMindMapResult {
  const streaming = Boolean(options?.streaming);
  if (utf8ByteLength(source) > MINDMAP_MAX_BYTES) {
    return { ok: false, error: '思维导图源码超过 64 KiB 上限，请精简内容' };
  }

  const normalized = source.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) {
    return {
      ok: false,
      error: streaming ? '正在生成思维导图…' : '内容为空，请输入 Markdown 大纲',
      ...(streaming ? { pending: true } : {}),
    };
  }

  const lines = normalized.split('\n');
  let startIndex = 0;
  let layout: MindMapLayout = 'right';

  if (lines[0]?.trim() === '---') {
    let closeIndex = -1;
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i]!.trim() === '---') {
        closeIndex = i;
        break;
      }
    }
    if (closeIndex === -1) {
      if (streaming) {
        return { ok: false, error: '正在生成思维导图…', pending: true };
      }
      return { ok: false, error: '头部配置缺少结束分隔线 ---' };
    }
    for (let i = 1; i < closeIndex; i += 1) {
      const entry = lines[i]!.trim();
      if (!entry || entry.startsWith('#')) continue;
      const colon = entry.indexOf(':');
      if (colon === -1) {
        return { ok: false, error: `第 ${i + 1} 行头部配置无效，应为 key: value 格式` };
      }
      const key = entry.slice(0, colon).trim().toLowerCase();
      const value = entry.slice(colon + 1).trim().toLowerCase();
      if (key === 'layout') {
        if (value !== 'right' && value !== 'left' && value !== 'both') {
          return { ok: false, error: `第 ${i + 1} 行头部配置 layout 仅支持 right、left 或 both` };
        }
        layout = value;
      }
    }
    startIndex = closeIndex + 1;
  }

  const effectiveEnd = lines.length;
  const virtualRoot: RawMindMapNode = { text: '思维导图', noteLines: [], children: [] };
  const headingStack: { level: number; node: RawMindMapNode }[] = [];
  const listStack: { indent: number; node: RawMindMapNode }[] = [];
  let lastNode: RawMindMapNode | null = null;
  let noteBroken = true;

  for (let i = startIndex; i < effectiveEnd; i += 1) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    const isLastLine = i === effectiveEnd - 1;

    if (!trimmed || isStandaloneHtmlComment(trimmed)) {
      noteBroken = true;
      continue;
    }

    if (streaming && isLastLine && isIncompleteStreamingTail(rawLine)) {
      continue;
    }

    const headingMatch = /^(#{1,6})[ \t]+(.+)$/.exec(rawLine);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = sanitizeMindMapText(headingMatch[2]!);
      if (!text) {
        if (streaming && isLastLine) continue;
        return { ok: false, error: `第 ${i + 1} 行标题内容为空` };
      }
      listStack.length = 0;
      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
        headingStack.pop();
      }
      const node: RawMindMapNode = { text, noteLines: [], children: [], headingLevel: level };
      if (headingStack.length > 0) {
        headingStack[headingStack.length - 1]!.node.children.push(node);
      } else if (level === 1 && virtualRoot.children.length === 1 && virtualRoot.children[0]!.headingLevel === 1) {
        virtualRoot.children[0]!.children.push(node);
      } else {
        virtualRoot.children.push(node);
      }
      headingStack.push({ level, node });
      lastNode = node;
      noteBroken = false;
      continue;
    }

    const listMatch = /^([ \t]*)(?:[-*+]|\d+\.)[ \t]+(.+)$/.exec(rawLine);
    if (listMatch) {
      const indent = measureIndent(listMatch[1]!);
      const text = sanitizeMindMapText(listMatch[2]!);
      if (!text) {
        if (streaming && isLastLine) continue;
        return { ok: false, error: `第 ${i + 1} 行列表节点内容为空` };
      }
      while (listStack.length > 0 && listStack[listStack.length - 1]!.indent >= indent) {
        listStack.pop();
      }
      const parent =
        listStack.length > 0
          ? listStack[listStack.length - 1]!.node
          : headingStack.length > 0
            ? headingStack[headingStack.length - 1]!.node
            : virtualRoot;
      const node: RawMindMapNode = { text, noteLines: [], children: [] };
      parent.children.push(node);
      listStack.push({ indent, node });
      lastNode = node;
      noteBroken = false;
      continue;
    }

    const noteMatch = /^[ \t]*>(?:[ \t]?(.*))?$/.exec(rawLine);
    if (noteMatch) {
      if (lastNode !== null && !noteBroken) {
        lastNode.noteLines.push(noteMatch[1] ?? '');
      }
      continue;
    }

    if (streaming && isLastLine) {
      continue;
    }
    return { ok: false, error: `第 ${i + 1} 行无法识别为节点或备注，请以 #、- 或 > 开头` };
  }

  if (virtualRoot.children.length === 0) {
    return {
      ok: false,
      error: streaming ? '正在生成思维导图…' : '未解析出有效节点，请至少包含一个 # 标题或 - 列表项',
      ...(streaming ? { pending: true } : {}),
    };
  }

  const chosenRoot = virtualRoot.children.length === 1 ? virtualRoot.children[0]! : virtualRoot;
  let nodeCount = 0;
  let maxDepth = 0;

  function finalize(raw: RawMindMapNode, id: string, depth: number): MindMapNode {
    nodeCount += 1;
    if (depth > maxDepth) maxDepth = depth;
    const note = sanitizeMindMapNote(raw.noteLines);
    return {
      id,
      text: raw.text,
      ...(note ? { note } : {}),
      children: raw.children.map((child, idx) =>
        finalize(child, id === 'root' ? String(idx) : `${id}-${idx}`, depth + 1),
      ),
    };
  }

  const root = finalize(chosenRoot, 'root', 1);
  if (nodeCount > MINDMAP_MAX_NODES) {
    return { ok: false, error: `思维导图节点数超过上限（最多 ${MINDMAP_MAX_NODES} 个），请拆分导图` };
  }
  if (maxDepth > MINDMAP_MAX_DEPTH) {
    return { ok: false, error: `思维导图层级超过上限（最多 ${MINDMAP_MAX_DEPTH} 层），请精简层级` };
  }

  return {
    ok: true,
    data: { layout, root, nodeCount },
  };
}

export function serializeMindMapMarkdown(data: MindMapBlockData): string {
  const output: string[] = [];
  if (data.layout !== 'right') {
    output.push('---', `layout: ${data.layout}`, '---');
  }

  function visit(node: MindMapNode, depth: number): void {
    const text = sanitizeMindMapText(node.text) || '未命名节点';
    if (depth === 0) {
      output.push(`# ${text}`);
    } else if (depth === 1) {
      output.push(`## ${text}`);
    } else {
      output.push(`${'  '.repeat(depth - 2)}- ${text}`);
    }

    const note = node.note ? sanitizeMindMapNote(node.note.replace(/\r\n?/g, '\n').split('\n')) : undefined;
    if (note) {
      const prefix = depth <= 1 ? '> ' : `${'  '.repeat(depth - 1)}> `;
      for (const line of note.split('\n')) {
        output.push(line ? `${prefix}${line}` : prefix.trimEnd());
      }
    }

    for (const child of node.children) {
      visit(child, depth + 1);
    }
  }

  visit(data.root, 0);
  return output.join('\n');
}

function paragraphBlock(text: string, createId: () => string): EditorBlock {
  return {
    type: 'paragraph',
    attrs: { blockId: createId() },
    content: [{ type: 'text', text }],
  };
}

function noteParagraphBlocks(note: string | undefined, createId: () => string): EditorBlock[] {
  if (!note) return [];
  const trimmed = note.trim();
  if (!trimmed) return [];
  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map(part => part.replace(/\n/g, ' ').trim())
    .filter(Boolean);
  return paragraphs.map(text => paragraphBlock(text, createId));
}

function buildNestedBulletList(nodes: MindMapNode[], createId: () => string): EditorBlock {
  const items: EditorBlock[] = nodes.map(node => {
    const content: EditorBlock[] = [
      paragraphBlock(node.text, createId),
      ...noteParagraphBlocks(node.note, createId),
    ];
    if (node.children.length > 0) {
      content.push(buildNestedBulletList(node.children, createId));
    }
    return {
      type: 'listItem',
      attrs: { blockId: createId() },
      content,
    };
  });
  return {
    type: 'bulletList',
    attrs: { blockId: createId() },
    content: items,
  };
}

export function mindMapToOutlineBlocks(
  data: MindMapBlockData,
  createId: () => string = createBlockId,
): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  blocks.push(...noteParagraphBlocks(data.root.note, createId));

  for (const level1 of data.root.children) {
    blocks.push({
      type: 'heading',
      attrs: { level: 2, blockId: createId() },
      content: [{ type: 'text', text: level1.text }],
    });
    blocks.push(...noteParagraphBlocks(level1.note, createId));

    for (const level2 of level1.children) {
      blocks.push({
        type: 'heading',
        attrs: { level: 3, blockId: createId() },
        content: [{ type: 'text', text: level2.text }],
      });
      blocks.push(...noteParagraphBlocks(level2.note, createId));

      if (level2.children.length > 0) {
        blocks.push(buildNestedBulletList(level2.children, createId));
      }
    }
  }

  return blocks;
}

export function parseRichBlock(lang: string, source: string, options?: ParseMindMapOptions): ParsedRichBlock {
  const normalizedLang = normalizeLanguage(lang);
  if (!isDontskbRichBlockLanguage(normalizedLang)) {
    return fail(normalizedLang, '不支持的可视化块语言');
  }

  if (normalizedLang === 'dontskb-mindmap') {
    const parsedMindMap = parseMindMapMarkdown(source, options);
    if (!parsedMindMap.ok) {
      return {
        ok: false,
        language: normalizedLang,
        error: parsedMindMap.error,
        ...(parsedMindMap.pending ? { pending: true } : {}),
      };
    }
    return {
      ok: true,
      language: 'dontskb-mindmap',
      data: parsedMindMap.data,
    };
  }

  const trimmed = source.trim();
  if (!trimmed) {
    return fail(normalizedLang, '内容为空，请输入 JSON 数据');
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
