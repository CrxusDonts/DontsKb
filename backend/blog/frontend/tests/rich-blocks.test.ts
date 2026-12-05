import { afterEach, describe, expect, it } from 'vitest';
import { enhanceContent } from '../src/lib/reader';
import {
  DONTSKB_RICH_BLOCK_LANGUAGES,
  isDontskbRichBlockLanguage,
  parseRichBlock,
  richBlockKindLabel,
} from '@dontskb/editor/rich-blocks';
import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';

class FakeClassList {
  private set = new Set<string>();
  constructor(private node: FakeElement) {}
  add(...tokens: string[]) {
    for (const token of tokens) {
      if (token) this.set.add(token);
    }
    this.sync();
  }
  remove(...tokens: string[]) {
    for (const token of tokens) this.set.delete(token);
    this.sync();
  }
  toggle(token: string, force?: boolean) {
    if (force === undefined ? !this.set.has(token) : force) {
      this.set.add(token);
    } else {
      this.set.delete(token);
    }
    this.sync();
  }
  contains(token: string) {
    return this.set.has(token);
  }
  [Symbol.iterator]() {
    return this.set.values();
  }
  setFromString(value: string) {
    this.set = new Set(value.split(/\s+/).filter(Boolean));
  }
  private sync() {
    this.node.attrs.class = [...this.set].join(' ');
  }
}

class FakeElement {
  attrs: Record<string, string> = {};
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = new FakeClassList(this);
  hidden = false;
  open = false;
  disabled = false;
  tabIndex = 0;
  type = '';
  id = '';
  isConnected = true;
  private _text = '';
  private listeners = new Map<string, Array<(event: { key?: string; preventDefault: () => void }) => void>>();

  constructor(
    public tagName: string,
    public namespaceURI = 'http://www.w3.org/1999/xhtml',
  ) {}

  get className() {
    return this.attrs.class ?? '';
  }
  set className(value: string) {
    this.classList.setFromString(value);
    this.attrs.class = value;
  }

  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map(child => child.textContent).join('');
  }
  set textContent(value: string) {
    this._text = value;
    this.children = [];
  }

  setAttribute(name: string, value: string) {
    this.attrs[name] = value;
    if (name === 'class') this.classList.setFromString(value);
    if (name === 'id') this.id = value;
  }
  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name]! : null;
  }
  hasAttribute(name: string) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }
  removeAttribute(name: string) {
    delete this.attrs[name];
  }

  append(...nodes: Array<FakeElement | string>) {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const span = new FakeElement('#text');
        span.textContent = node;
        span.parentElement = this;
        this.children.push(span);
      } else {
        this.detach(node);
        node.parentElement = this;
        this.children.push(node);
      }
    }
  }

  prepend(...nodes: Array<FakeElement | string>) {
    for (const node of [...nodes].reverse()) {
      if (typeof node === 'string') {
        const span = new FakeElement('#text');
        span.textContent = node;
        span.parentElement = this;
        this.children.unshift(span);
      } else {
        this.detach(node);
        node.parentElement = this;
        this.children.unshift(node);
      }
    }
  }

  remove() {
    this.detach(this);
  }

  replaceChildren(...nodes: Array<FakeElement | string>) {
    for (const child of [...this.children]) this.detach(child);
    this.append(...nodes);
  }

  before(node: FakeElement) {
    if (!this.parentElement) return;
    this.detach(node);
    const siblings = this.parentElement.children;
    const idx = siblings.indexOf(this);
    if (idx >= 0) {
      node.parentElement = this.parentElement;
      siblings.splice(idx, 0, node);
    }
  }

  private detach(node: FakeElement) {
    if (!node.parentElement) return;
    const prev = node.parentElement.children;
    const idx = prev.indexOf(node);
    if (idx >= 0) prev.splice(idx, 1);
    node.parentElement = null;
  }

  addEventListener(type: string, listener: (event: { key?: string; preventDefault: () => void }) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, key?: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ key, preventDefault: () => undefined });
    }
  }

  focus() {}
  contains(node: FakeElement | null): boolean {
    if (!node) return false;
    if (node === this) return true;
    return this.children.some(child => child.contains(node));
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const matches: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (matchesSelector(child, node, selector)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }

  findAll(predicate: (node: FakeElement) => boolean): FakeElement[] {
    const matches: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (predicate(child)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
}

function matchesSelector(node: FakeElement, parent: FakeElement, selector: string): boolean {
  if (selector === '.prose pre > code') {
    return node.tagName.toLowerCase() === 'code' && parent.tagName.toLowerCase() === 'pre';
  }
  if (selector === '.prose figure img') {
    return node.tagName.toLowerCase() === 'img' && parent.tagName.toLowerCase() === 'figure';
  }
  if (selector === 'details' || selector === 'summary') {
    return node.tagName.toLowerCase() === selector;
  }
  return false;
}

const originalDocument = globalThis.document;
const originalMatchMedia = globalThis.matchMedia;

function installFakeDom() {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      documentElement: new FakeElement('html'),
      createElement: (tag: string) => new FakeElement(tag),
      createElementNS: (ns: string, tag: string) => new FakeElement(tag, ns),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  });
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
}

afterEach(() => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: originalMatchMedia });
});

describe('dontskb rich blocks schema & parser', () => {
  it('recognizes all 5 controlled rich block languages and labels', () => {
    expect(DONTSKB_RICH_BLOCK_LANGUAGES).toEqual([
      'dontskb-chart',
      'dontskb-metrics',
      'dontskb-timeline',
      'dontskb-tabs',
      'dontskb-mindmap',
    ]);
    expect(isDontskbRichBlockLanguage('DONTSKB-CHART')).toBe(true);
    expect(isDontskbRichBlockLanguage('DONTSKB-MINDMAP')).toBe(true);
    expect(isDontskbRichBlockLanguage('typescript')).toBe(false);
    expect(richBlockKindLabel('dontskb-metrics')).toBe('指标卡');
    expect(richBlockKindLabel('dontskb-tabs')).toBe('分栏视图');
    expect(richBlockKindLabel('dontskb-mindmap')).toBe('思维导图');
  });

  it('validates chart single-series, multi-series, and rejects invalid payloads', () => {
    const pie = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'pie',
        title: '来源占比',
        unit: '篇',
        data: [
          { label: '技术', value: 12 },
          { label: '随笔', value: 8 },
        ],
      }),
    );
    expect(pie.ok).toBe(true);

    const multi = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'line',
        categories: ['Q1', 'Q2', 'Q3'],
        series: [
          { name: '访问', values: [10, 20, 35] },
          { name: '收藏', values: [2, 5, 9] },
        ],
      }),
    );
    expect(multi.ok).toBe(true);

    const badPie = parseRichBlock('dontskb-chart', JSON.stringify({ type: 'pie', data: [{ label: 'X', value: -1 }] }));
    expect(badPie.ok).toBe(false);

    const badMulti = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'pie',
        categories: ['A'],
        series: [{ name: 'S', values: [1] }],
      }),
    );
    expect(badMulti.ok).toBe(false);

    const mismatched = parseRichBlock(
      'dontskb-chart',
      JSON.stringify({
        type: 'bar',
        categories: ['A', 'B'],
        series: [{ name: 'S', values: [1] }],
      }),
    );
    expect(mismatched.ok).toBe(false);
  });

  it('validates metrics, timeline, and tabs schemas strictly', () => {
    expect(
      parseRichBlock(
        'dontskb-metrics',
        JSON.stringify({
          title: '核心指标',
          columns: 3,
          items: [{ label: '日活', value: 1280, delta: '+12%', trend: 'up', note: '环比上升' }],
        }),
      ).ok,
    ).toBe(true);

    expect(
      parseRichBlock('dontskb-metrics', JSON.stringify({ columns: 5, items: [{ label: 'A', value: 1 }] })).ok,
    ).toBe(false);

    expect(
      parseRichBlock(
        'dontskb-timeline',
        JSON.stringify({
          title: '里程碑',
          items: [{ time: '2026-11', title: '发布 v1', summary: '上线', tag: '核心', status: 'done' }],
        }),
      ).ok,
    ).toBe(true);

    expect(
      parseRichBlock(
        'dontskb-tabs',
        JSON.stringify({
          title: '方案对比',
          tabs: [{ label: '方案 A', summary: '轻量', items: ['低成本', '易维护'], body: '推荐中小团队' }],
        }),
      ).ok,
    ).toBe(true);
  });
});

describe('dontskb rich blocks safe DOM/SVG rendering and reader integration', () => {
  it('renders charts via SVG createElementNS, toggles data table, and never executes untrusted strings', () => {
    installFakeDom();
    const payload = JSON.stringify({
      type: 'bar',
      title: '<img src=x onerror=alert(1)>',
      subtitle: '<script>evil()</script>',
      unit: 'ms',
      data: [
        { label: '<b>P50</b>', value: 42 },
        { label: 'P95', value: 118 },
      ],
    });
    const rendered = renderRichBlockElement('dontskb-chart', payload);
    expect(rendered.ok).toBe(true);
    const root = rendered.element as unknown as FakeElement;

    const svgs = root.findAll(n => n.tagName === 'svg' && n.namespaceURI === 'http://www.w3.org/2000/svg');
    expect(svgs).toHaveLength(1);
    expect(root.findAll(n => n.tagName.toLowerCase() === 'script' || n.tagName.toLowerCase() === 'img')).toHaveLength(
      0,
    );

    const titleEl = root.findAll(n => n.classList.contains('rich-block-title'))[0]!;
    expect(titleEl.textContent).toBe('<img src=x onerror=alert(1)>');

    const buttons = root.findAll(n => n.classList.contains('rich-toggle-btn'));
    expect(buttons).toHaveLength(2);
    const tableWrap = root.findAll(n => n.classList.contains('table-scroll'))[0]!;
    expect(tableWrap.hidden).toBe(true);
    buttons[1]!.dispatch('click');
    expect(tableWrap.hidden).toBe(false);
    expect(svgs[0]!.style.display).toBe('none');
    expect(buttons[1]!.getAttribute('aria-pressed')).toBe('true');
    buttons[0]!.dispatch('click');
    expect(tableWrap.hidden).toBe(true);
    expect(svgs[0]!.style.display).toBe('');
  });

  it('renders metrics, timeline, and accessible keyboard-navigable tabs', () => {
    installFakeDom();
    const metrics = renderRichBlockElement(
      'dontskb-metrics',
      JSON.stringify({
        columns: 4,
        items: [
          { label: '吞吐', value: 3200, delta: '+8%', trend: 'up' },
          { label: '错误率', value: '0.1%', delta: '-0.2%', trend: 'down' },
        ],
      }),
    );
    expect(metrics.ok).toBe(true);
    const metricsRoot = metrics.element as unknown as FakeElement;
    const grid = metricsRoot.findAll(n => n.classList.contains('rich-metrics-grid'))[0]!;
    expect(grid.getAttribute('data-columns')).toBe('4');

    const timeline = renderRichBlockElement(
      'dontskb-timeline',
      JSON.stringify({
        items: [
          { time: 'Day 1', title: '设计', status: 'done' },
          { time: 'Day 2', title: '联调', status: 'active', tag: '进行中' },
        ],
      }),
    );
    expect(timeline.ok).toBe(true);
    const timelineRoot = timeline.element as unknown as FakeElement;
    expect(timelineRoot.findAll(n => n.classList.contains('is-active'))).toHaveLength(1);

    const tabs = renderRichBlockElement(
      'dontskb-tabs',
      JSON.stringify({
        title: '架构比较',
        tabs: [
          { label: '本地缓存', summary: '快', items: ['零网络'] },
          { label: '远程存储', summary: '持久', body: '跨设备同步' },
        ],
      }),
    );
    expect(tabs.ok).toBe(true);
    const tabsRoot = tabs.element as unknown as FakeElement;
    const tabBtns = tabsRoot.findAll(n => n.getAttribute('role') === 'tab');
    const panels = tabsRoot.findAll(n => n.getAttribute('role') === 'tabpanel');
    expect(tabBtns).toHaveLength(2);
    expect(panels[0]!.hidden).toBe(false);
    expect(panels[1]!.hidden).toBe(true);
    tabBtns[0]!.dispatch('keydown', 'ArrowRight');
    expect(tabBtns[1]!.getAttribute('aria-selected')).toBe('true');
    expect(panels[0]!.hidden).toBe(true);
    expect(panels[1]!.hidden).toBe(false);
  });

  it('wires rich blocks into enhanceContent without source details when valid and keeps open fallback when invalid', async () => {
    installFakeDom();
    const article = new FakeElement('article');
    article.className = 'prose';

    const validPre = new FakeElement('pre');
    validPre.setAttribute('data-width-percent', '80');
    const validCode = new FakeElement('code');
    validCode.dataset.language = 'dontskb-metrics';
    validCode.textContent = JSON.stringify({ items: [{ label: '完成度', value: '100%' }] });
    validPre.append(validCode);

    const invalidPre = new FakeElement('pre');
    const invalidCode = new FakeElement('code');
    invalidCode.dataset.language = 'dontskb-chart';
    invalidCode.textContent = '{bad json';
    invalidPre.append(invalidCode);

    article.append(validPre, invalidPre);
    await enhanceContent(article as unknown as ParentNode);

    const figures = article.findAll(n => n.tagName === 'figure' && n.classList.contains('rich-block-figure'));
    expect(figures).toHaveLength(2);
    expect(figures[0]!.getAttribute('data-width-percent')).toBe('80');
    expect(figures[0]!.findAll(n => n.tagName === 'details' && n.classList.contains('diagram-source'))).toHaveLength(0);
    expect(figures[0]!.findAll(n => n.classList.contains('code-block'))).toHaveLength(0);

    const invalidDetails = figures[1]!.findAll(
      n => n.tagName === 'details' && n.classList.contains('diagram-source'),
    )[0]!;
    expect(invalidDetails.open).toBe(true);
    expect(figures[1]!.findAll(n => n.getAttribute('role') === 'alert')).toHaveLength(1);
  });

  it('omits source details for valid dontskb-mindmap blocks and sizes stage adaptively', async () => {
    installFakeDom();
    const article = new FakeElement('article');
    article.className = 'prose';

    const mindPre = new FakeElement('pre');
    const mindCode = new FakeElement('code');
    mindCode.dataset.language = 'dontskb-mindmap';
    mindCode.textContent =
      '# 外行看具身智能\n- 一、宏观闭环\n  - System 2\n  - System 1\n  - System 0\n- 二、大脑内部\n  - VLA\n  - 世界模型';
    mindPre.append(mindCode);

    article.append(mindPre);
    await enhanceContent(article as unknown as ParentNode);

    const figure = article.findAll(n => n.tagName === 'figure' && n.classList.contains('mindmap-figure'))[0]!;
    expect(figure).toBeDefined();
    expect(figure.findAll(n => n.tagName === 'details' && n.classList.contains('diagram-source'))).toHaveLength(0);
    expect(figure.textContent).not.toContain('查看源码');
    expect(figure.findAll(n => n.classList.contains('blog-mindmap-shell'))).toHaveLength(1);
    expect(figure.findAll(n => n.classList.contains('blog-mindmap-stage'))[0]!.style.height).toBe('380px');
  });

  it('wires invalid dontskb-mindmap blocks with line-numbered alert and open source fallback', async () => {
    installFakeDom();
    const article = new FakeElement('article');
    article.className = 'prose';

    const invalidMindPre = new FakeElement('pre');
    const invalidMindCode = new FakeElement('code');
    invalidMindCode.dataset.language = 'dontskb-mindmap';
    invalidMindCode.textContent = '# 主题\n普通文本行漏写前缀';
    invalidMindPre.append(invalidMindCode);

    article.append(invalidMindPre);
    await enhanceContent(article as unknown as ParentNode);

    const figure = article.findAll(n => n.tagName === 'figure' && n.classList.contains('mindmap-figure'))[0]!;
    expect(figure).toBeDefined();
    expect(figure.textContent).toContain('第 2 行');
    expect(figure.findAll(n => n.tagName === 'details' && n.classList.contains('diagram-source'))[0]!.open).toBe(true);
  });
});
