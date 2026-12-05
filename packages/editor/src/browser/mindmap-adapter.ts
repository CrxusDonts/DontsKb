/// <reference path="./css.d.ts" />
import type MindElixir from 'mind-elixir';
import type { MindElixirData, NodeObj, Options, Theme } from 'mind-elixir';
import {
  MINDMAP_MAX_NOTE_LENGTH,
  MINDMAP_MAX_TEXT_LENGTH,
  type MindMapBlockData,
  type MindMapLayout,
  type MindMapNode,
  mindMapBranchSide,
} from '../rich-blocks';
import type { MindMapThemeTokens } from './mindmap-svg-export';

export type { MindMapThemeTokens };

export interface MindMapSelectedNode {
  id: string;
  text: string;
  note: string;
  isRoot: boolean;
}

export interface MountMindMapOptions {
  data: MindMapBlockData;
  editable: boolean;
  theme: MindMapThemeTokens;
  isDark?: boolean;
  /** When true (embedded on touch devices), lets single-finger vertical swipes scroll the page. */
  touchScrollPass?: boolean;
  /** Minimum scale floor applied after initial auto-fit so dense trees remain readable inline. */
  minInitialScale?: number;
  onChange?: (next: MindMapBlockData) => void;
  onSelectNode?: (selected: MindMapSelectedNode | null) => void;
  onScaleChange?: (scale: number) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

export interface MindMapCanvasController {
  updateData: (next: MindMapBlockData) => void;
  updateTheme: (theme: MindMapThemeTokens, isDark?: boolean) => void;
  setEditable: (editable: boolean) => void;
  setLayout: (layout: MindMapLayout) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  fit: () => void;
  getScale: () => number;
  addChildToSelected: () => Promise<void>;
  addSiblingToSelected: () => Promise<void>;
  beginEditSelected: () => Promise<void>;
  removeSelected: () => Promise<void>;
  updateSelectedNote: (note: string) => void;
  getSelectedNode: () => MindMapSelectedNode | null;
  destroy: () => void;
}

const MIN_SCALE = 0.4;
const MAX_SCALE = 2.0;
const SCALE_STEP = 0.15;

const WORKSPACE_FALLBACK_LIGHT: MindMapThemeTokens = {
  bg: '#fbfbfa',
  surface: '#fbfbfa',
  rootBg: '#fbfbfa',
  rootBorder: '#c8c8c3',
  border: '#dcdcd8',
  line: '#b4b4b9',
  ink: '#111113',
  inkMuted: '#6e6e73',
  accent: '#b4791f',
  accentSoft: 'rgb(242 201 122 / 0.22)',
  fontFamily: '-apple-system, "SF Pro Text", "PingFang SC", system-ui, sans-serif',
};

const WORKSPACE_FALLBACK_DARK: MindMapThemeTokens = {
  bg: '#151518',
  surface: '#1e1e22',
  rootBg: '#1e1e22',
  rootBorder: '#3f3f46',
  border: '#303034',
  line: '#4a4a50',
  ink: '#f5f5f7',
  inkMuted: '#98989f',
  accent: '#e9b45c',
  accentSoft: 'rgb(233 180 92 / 0.18)',
  fontFamily: '-apple-system, "SF Pro Text", "PingFang SC", system-ui, sans-serif',
};

function readCssVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const value = style.getPropertyValue(name).trim();
  return value || fallback;
}

export function detectDarkAppearance(element?: Element | null): boolean {
  const doc = element?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const explicit = doc?.documentElement.getAttribute('data-theme');
  if (explicit === 'dark') return true;
  if (explicit === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

/** Resolves concrete workspace Native theme tokens from the computed style of [element]. */
export function resolveWorkspaceMindMapTheme(element?: Element | null): {
  tokens: MindMapThemeTokens;
  isDark: boolean;
} {
  const isDark = detectDarkAppearance(element);
  const fallback = isDark ? WORKSPACE_FALLBACK_DARK : WORKSPACE_FALLBACK_LIGHT;
  if (!element || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return { tokens: fallback, isDark };
  }
  const style = window.getComputedStyle(element);
  return {
    isDark,
    tokens: {
      bg: readCssVar(style, '--kb-reading-surface-solid', fallback.bg),
      surface: readCssVar(style, '--kb-glass-solid', fallback.surface),
      rootBg: readCssVar(style, '--kb-reading-surface-solid', fallback.rootBg),
      rootBorder: readCssVar(style, '--kb-line-strong', fallback.rootBorder),
      border: readCssVar(style, '--kb-hairline', fallback.border),
      line: readCssVar(style, '--kb-ink-3', fallback.line),
      ink: readCssVar(style, '--kb-ink', fallback.ink),
      inkMuted: readCssVar(style, '--kb-ink-2', fallback.inkMuted),
      accent: readCssVar(style, '--kb-amber', fallback.accent),
      accentSoft: readCssVar(style, '--kb-accent-soft', fallback.accentSoft),
      fontFamily: readCssVar(style, '--kb-font-ui', fallback.fontFamily),
    },
  };
}

export function applyMindMapThemeVariables(element: HTMLElement, tokens: MindMapThemeTokens): void {
  element.style.setProperty('--kb-mm-bg', tokens.bg);
  element.style.setProperty('--kb-mm-surface', tokens.surface);
  element.style.setProperty('--kb-mm-root-bg', tokens.rootBg);
  element.style.setProperty('--kb-mm-root-border', tokens.rootBorder);
  element.style.setProperty('--kb-mm-border', tokens.border);
  element.style.setProperty('--kb-mm-line', tokens.line);
  element.style.setProperty('--kb-mm-ink', tokens.ink);
  element.style.setProperty('--kb-mm-ink-muted', tokens.inkMuted);
  element.style.setProperty('--kb-mm-accent', tokens.accent);
  element.style.setProperty('--kb-mm-accent-soft', tokens.accentSoft);
  element.style.setProperty('--kb-mm-font', tokens.fontFamily);
}

export function buildMindElixirTheme(tokens: MindMapThemeTokens, isDark = false): Theme {
  return {
    name: isDark ? 'DontsKbDark' : 'DontsKbLight',
    type: isDark ? 'dark' : 'light',
    palette: [tokens.line],
    cssVar: {
      '--node-gap-x': '20px',
      '--node-gap-y': '8px',
      '--main-gap-x': '32px',
      '--main-gap-y': '14px',
      '--main-color': tokens.ink,
      '--main-bgcolor': tokens.surface,
      '--main-bgcolor-transparent': tokens.surface,
      '--main-border': `0.75px solid ${tokens.border}`,
      '--color': tokens.ink,
      '--bgcolor': 'transparent',
      '--selected': tokens.accent,
      '--accent-color': tokens.accent,
      '--root-color': tokens.ink,
      '--root-bgcolor': tokens.rootBg,
      '--root-border-color': tokens.rootBorder,
      '--root-radius': '8px',
      '--main-radius': '8px',
      '--topic-padding': '5px 12px',
      '--panel-color': tokens.ink,
      '--panel-bgcolor': tokens.surface,
      '--panel-border-color': tokens.border,
      '--map-padding': '24px',
    },
  };
}

function layoutToDirection(layout: MindMapLayout): 0 | 1 | 2 {
  if (layout === 'left') return 0;
  if (layout === 'right') return 1;
  return 2;
}

function noteTags(note: string | undefined): NodeObj['tags'] {
  if (!note || !note.trim()) return undefined;
  return [{ text: '注', className: 'kb-mm-note-badge' }];
}

export function toMindElixirData(data: MindMapBlockData): MindElixirData {
  const totalTop = data.root.children.length;

  function convert(node: MindMapNode, depth: number, topIndex?: number): NodeObj {
    const direction =
      depth === 1 && typeof topIndex === 'number'
        ? mindMapBranchSide(data.layout, topIndex, totalTop) === 'left'
          ? 0
          : 1
        : undefined;
    const tags = noteTags(node.note);
    return {
      id: node.id,
      topic: node.text,
      ...(node.note ? { note: node.note } : {}),
      ...(tags ? { tags } : {}),
      ...(direction !== undefined ? { direction } : {}),
      children: node.children.map((child, idx) => convert(child, depth + 1, depth === 0 ? idx : undefined)),
    };
  }

  return {
    direction: layoutToDirection(data.layout),
    nodeData: convert(data.root, 0),
  };
}

function sanitizeEditableText(value: unknown): string {
  const collapsed = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '未命名节点';
  return collapsed.length > MINDMAP_MAX_TEXT_LENGTH ? collapsed.slice(0, MINDMAP_MAX_TEXT_LENGTH) : collapsed;
}

function sanitizeEditableNote(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\r\n?/g, '\n').trim();
  if (!trimmed) return undefined;
  return trimmed.length > MINDMAP_MAX_NOTE_LENGTH ? trimmed.slice(0, MINDMAP_MAX_NOTE_LENGTH) : trimmed;
}

export function fromMindElixirData(raw: MindElixirData, layout: MindMapLayout): MindMapBlockData {
  let nodeCount = 0;

  function convert(node: NodeObj, pathId: string): MindMapNode {
    nodeCount += 1;
    const note = sanitizeEditableNote(node.note);
    return {
      id: pathId,
      text: sanitizeEditableText(node.topic),
      ...(note ? { note } : {}),
      children: (node.children ?? []).map((child, idx) =>
        convert(child, pathId === 'root' ? String(idx) : `${pathId}-${idx}`),
      ),
    };
  }

  const root = convert(raw.nodeData, 'root');
  return { layout, root, nodeCount };
}

let mindElixirModulePromise: Promise<typeof import('mind-elixir')> | undefined;

async function loadMindElixir(): Promise<typeof import('mind-elixir')> {
  if (!mindElixirModulePromise) {
    mindElixirModulePromise = Promise.all([
      import('mind-elixir'),
      import('mind-elixir/style.css'),
      import('./mindmap.css'),
    ]).then(([mod]) => mod);
  }
  return mindElixirModulePromise;
}

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.id === 'input-box' || target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const MUTATING_OPERATIONS = new Set<string>([
  'addChild',
  'insertSibling',
  'insertParent',
  'finishEdit',
  'removeNodes',
  'moveNodesAfter',
  'moveNodesBefore',
  'moveNodesIn',
  'reshapeNode',
  'copyNodes',
]);

export async function mountMindMapCanvas(
  container: HTMLElement,
  options: MountMindMapOptions,
): Promise<MindMapCanvasController> {
  const { default: MindElixirClass } = await loadMindElixir();
  return mountMindMapWithEngine(MindElixirClass, container, options);
}

/** Synchronous entry point for bundled hosts (such as editor-host IIFE) that statically bundle mind-elixir. */
export async function mountMindMapWithEngine(
  MindElixirClass: typeof MindElixir,
  container: HTMLElement,
  options: MountMindMapOptions,
): Promise<MindMapCanvasController> {

  const host = document.createElement('div');
  host.className = 'kb-mm-host';
  if (options.touchScrollPass) host.dataset.touchScrollPass = 'true';
  applyMindMapThemeVariables(host, options.theme);
  container.replaceChildren(host);

  let currentLayout: MindMapLayout = options.data.layout;
  let currentEditable = options.editable;
  let currentTheme = options.theme;
  let currentDark = Boolean(options.isDark);
  let destroyed = false;
  let suppressingEmit = false;
  let selectedId: string | null = null;
  let mind: MindElixir | null = null;

  const clampScale = (next: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(next.toFixed(2))));

  const readSelected = (): MindMapSelectedNode | null => {
    if (!mind || !selectedId) return null;
    const obj = mind.getObjById(selectedId, mind.nodeData);
    if (!obj) return null;
    return {
      id: obj.id,
      text: String(obj.topic ?? ''),
      note: typeof obj.note === 'string' ? obj.note : '',
      isRoot: obj.id === mind.nodeData.id,
    };
  };

  const notifySelection = () => {
    options.onSelectNode?.(readSelected());
  };

  const emitChange = () => {
    if (destroyed || suppressingEmit || !mind || !currentEditable) return;
    const next = fromMindElixirData(mind.getData(), currentLayout);
    options.onChange?.(next);
  };

  const initOptions: Options = {
    el: host,
    direction: layoutToDirection(currentLayout),
    editable: currentEditable,
    contextMenu: false,
    toolBar: false,
    allowUndo: false,
    keypress: currentEditable,
    newTopicName: '新节点',
    scaleMin: MIN_SCALE,
    scaleMax: MAX_SCALE,
    alignment: 'nodes',
    theme: buildMindElixirTheme(currentTheme, currentDark),
    handleWheel: (event: WheelEvent) => {
      // Never hijack ordinary vertical page scrolling; zoom only on Ctrl/Cmd + wheel (or trackpad pinch).
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (!mind) return;
      const factor = event.deltaY < 0 ? 1 + SCALE_STEP : 1 - SCALE_STEP;
      const next = clampScale((mind.scaleVal || 1) * factor);
      mind.scale(next);
      options.onScaleChange?.(next);
    },
  };

  mind = new MindElixirClass(initOptions);
  await mind.init(toMindElixirData(options.data));
  if (destroyed) {
    mind.destroy();
    return createNoopController();
  }

  requestAnimationFrame(() => {
    if (destroyed || !mind) return;
    try {
      mind.scaleFit();
      const minInitial = options.minInitialScale;
      if (typeof minInitial === 'number' && Number.isFinite(minInitial) && (mind.scaleVal || 1) < minInitial) {
        mind.scale(clampScale(minInitial));
        mind.toCenter();
      }
      options.onScaleChange?.(mind.scaleVal || 1);
    } catch {
      /* jsdom or hidden containers have zero bounding rects */
    }
  });

  mind.bus.addListener('operation', operation => {
    if (destroyed || suppressingEmit) return;
    if (operation.name === 'finishEdit' || MUTATING_OPERATIONS.has(operation.name)) {
      emitChange();
      notifySelection();
    }
  });

  mind.bus.addListener('selectNodes', nodes => {
    selectedId = nodes[0]?.id ?? null;
    notifySelection();
  });

  mind.bus.addListener('selectNewNode', node => {
    selectedId = node?.id ?? null;
    notifySelection();
  });

  mind.bus.addListener('unselectNodes', () => {
    if (!mind || mind.currentNodes.length === 0) {
      selectedId = null;
      notifySelection();
    }
  });

  mind.bus.addListener('scale', nextScale => {
    options.onScaleChange?.(nextScale);
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!currentEditable || isTextInputTarget(event.target)) return;
    const isMod = event.metaKey || event.ctrlKey;
    if (!isMod || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      options.onUndo?.();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      event.stopPropagation();
      options.onRedo?.();
    }
  };
  host.addEventListener('keydown', handleKeyDown, true);

  const selectedTopicElement = () => {
    if (!mind) return undefined;
    if (mind.currentNodes[0]) return mind.currentNodes[0];
    if (selectedId) return mind.findEle(selectedId);
    return mind.findEle(mind.nodeData.id);
  };

  const applyScale = (next: number) => {
    if (!mind || destroyed) return;
    const clamped = clampScale(next);
    mind.scale(clamped);
    options.onScaleChange?.(clamped);
  };

  return {
    updateData(next) {
      if (!mind || destroyed) return;
      const layoutChanged = next.layout !== currentLayout;
      currentLayout = next.layout;
      const prevScale = mind.scaleVal || 1;
      const prevScrollLeft = mind.container?.scrollLeft ?? 0;
      const prevScrollTop = mind.container?.scrollTop ?? 0;

      suppressingEmit = true;
      try {
        const nextElixir = toMindElixirData(next);
        if (layoutChanged) {
          mind.direction = layoutToDirection(currentLayout);
          mind.refresh(nextElixir);
          try {
            mind.scaleFit();
            options.onScaleChange?.(mind.scaleVal || 1);
          } catch {
            /* ignore zero-size container */
          }
        } else {
          const applied = mind.diffRefresh(nextElixir);
          if (!applied) {
            mind.refresh(nextElixir);
          }
          if (prevScale !== (mind.scaleVal || 1)) {
            mind.scale(prevScale);
          }
          if (mind.container) {
            mind.container.scrollLeft = prevScrollLeft;
            mind.container.scrollTop = prevScrollTop;
          }
        }
      } finally {
        suppressingEmit = false;
      }

      if (selectedId && !mind.getObjById(selectedId, mind.nodeData)) {
        selectedId = null;
      }
      notifySelection();
    },

    updateTheme(theme, isDark) {
      if (!mind || destroyed) return;
      currentTheme = theme;
      if (isDark !== undefined) currentDark = isDark;
      applyMindMapThemeVariables(host, currentTheme);
      mind.changeTheme(buildMindElixirTheme(currentTheme, currentDark));
    },

    setEditable(editable) {
      if (!mind || destroyed) return;
      currentEditable = editable;
      if (editable) mind.enableEdit();
      else mind.disableEdit();
    },

    setLayout(layout) {
      if (!mind || destroyed || layout === currentLayout) return;
      currentLayout = layout;
      const current = fromMindElixirData(mind.getData(), currentLayout);
      suppressingEmit = true;
      try {
        mind.direction = layoutToDirection(currentLayout);
        mind.refresh(toMindElixirData(current));
        try {
          mind.scaleFit();
          options.onScaleChange?.(mind.scaleVal || 1);
        } catch {
          /* ignore */
        }
      } finally {
        suppressingEmit = false;
      }
      emitChange();
    },

    zoomIn() {
      applyScale((mind?.scaleVal || 1) + SCALE_STEP);
    },

    zoomOut() {
      applyScale((mind?.scaleVal || 1) - SCALE_STEP);
    },

    resetZoom() {
      applyScale(1);
      mind?.toCenter();
    },

    fit() {
      if (!mind || destroyed) return;
      try {
        mind.scaleFit();
        options.onScaleChange?.(mind.scaleVal || 1);
      } catch {
        /* ignore */
      }
    },

    getScale() {
      return mind?.scaleVal || 1;
    },

    async addChildToSelected() {
      if (!mind || destroyed || !currentEditable) return;
      const target = selectedTopicElement();
      if (!target) return;
      await mind.addChild(target);
    },

    async addSiblingToSelected() {
      if (!mind || destroyed || !currentEditable) return;
      const target = selectedTopicElement();
      if (!target || target.nodeObj?.id === mind.nodeData.id) return;
      await mind.insertSibling('after', target);
    },

    async beginEditSelected() {
      if (!mind || destroyed || !currentEditable) return;
      const target = selectedTopicElement();
      if (!target) return;
      await mind.beginEdit(target);
    },

    async removeSelected() {
      if (!mind || destroyed || !currentEditable) return;
      const target = selectedTopicElement();
      if (!target || target.nodeObj?.id === mind.nodeData.id) return;
      await mind.removeNodes([target]);
    },

    updateSelectedNote(note) {
      if (!mind || destroyed || !currentEditable || !selectedId) return;
      const target = mind.findEle(selectedId);
      const obj = mind.getObjById(selectedId, mind.nodeData);
      if (!target || !obj) return;
      const sanitized = sanitizeEditableNote(note);
      const existing = sanitizeEditableNote(obj.note);
      if (sanitized === existing) return;
      const tags = noteTags(sanitized);
      void mind.reshapeNode(target, {
        note: sanitized ?? '',
        tags: tags ?? [],
      });
    },

    getSelectedNode() {
      return readSelected();
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      host.removeEventListener('keydown', handleKeyDown, true);
      try {
        mind?.destroy();
      } catch {
        /* ignore cleanup errors in detached DOM */
      }
      mind = null;
      host.remove();
    },
  };
}

function createNoopController(): MindMapCanvasController {
  return {
    updateData: () => {},
    updateTheme: () => {},
    setEditable: () => {},
    setLayout: () => {},
    zoomIn: () => {},
    zoomOut: () => {},
    resetZoom: () => {},
    fit: () => {},
    getScale: () => 1,
    addChildToSelected: async () => {},
    addSiblingToSelected: async () => {},
    beginEditSelected: async () => {},
    removeSelected: async () => {},
    updateSelectedNote: () => {},
    getSelectedNode: () => null,
    destroy: () => {},
  };
}
