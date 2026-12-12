import { isImeComposing } from '@dontskb/editor/browser/ime';
import {
  type MindMapCanvasController,
  type MindMapSelectedNode,
  resolveWorkspaceMindMapTheme,
} from '@dontskb/editor/browser/mindmap-adapter';
import { BUNDLED_MINDMAP_CSS, mountBundledMindMapCanvas } from '@dontskb/editor/browser/mindmap-bundled';
import { MINDMAP_MAX_NOTE_LENGTH, type MindMapBlockData, type MindMapLayout } from '@dontskb/editor/rich-blocks';

export interface NativeMindMapMountOptions {
  data: MindMapBlockData;
  editable: boolean;
  fixedHeight: boolean;
  onChange: (next: MindMapBlockData) => void;
  onUndo: () => void;
  onRedo: () => void;
  onLayoutChange: (layout: MindMapLayout) => void;
}

export interface NativeMindMapInstance {
  updateData: (next: MindMapBlockData) => void;
  refreshTheme: () => void;
  setEditable: (editable: boolean) => void;
  setFixedHeight: (fixed: boolean) => void;
  destroy: () => void;
}

const HOST_CHROME_CSS = `
.native-mm-wrap {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  color: var(--kb-ink);
  font-family: var(--kb-font-ui);
}
.native-mm-wrap.is-fixed {
  height: 100%;
}
.native-mm-stage {
  position: relative;
  width: 100%;
  height: 360px;
  min-height: 220px;
  overflow: hidden;
}
.native-mm-wrap.is-fixed .native-mm-stage {
  flex: 1 1 auto;
  height: auto;
}
.native-mm-canvas {
  width: 100%;
  height: 100%;
}
.native-mm-zoom {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 6px;
  border-radius: 9999px;
  border: 0.5px solid var(--kb-hairline);
  background: var(--kb-reading-surface-solid);
  color: var(--kb-ink-2);
  font-size: 11.5px;
}
.native-mm-zoom button {
  height: 24px;
  min-width: 24px;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  color: var(--kb-ink-2);
  font: inherit;
  cursor: pointer;
  padding: 0 6px;
}
.native-mm-zoom button:hover {
  background: var(--kb-hover);
  color: var(--kb-ink);
}
.native-mm-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px;
  border-top: 0.5px solid var(--kb-hairline);
  background: var(--kb-well);
  font-size: 12px;
  color: var(--kb-ink-2);
}
.native-mm-touch-bar {
  display: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
@media (pointer: coarse), (max-width: 640px) {
  .native-mm-touch-bar.is-visible {
    display: flex;
  }
}
.native-mm-touch-bar button {
  min-height: 36px;
  padding: 0 12px;
  border: 0.5px solid var(--kb-hairline);
  border-radius: 9999px;
  background: var(--kb-reading-surface-solid);
  color: var(--kb-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.native-mm-touch-bar button.is-danger {
  margin-left: auto;
  color: var(--kb-danger);
}
.native-mm-note-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.native-mm-node-chip {
  flex: 0 0 auto;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 8px;
  border-radius: 8px;
  background: var(--kb-accent-soft);
  color: var(--kb-ink);
  font-weight: 500;
  font-size: 11.5px;
}
.native-mm-note-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border: 0.5px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--kb-ink);
  font: inherit;
  font-size: 12px;
}
.native-mm-note-input:focus {
  outline: none;
  border-color: var(--kb-hairline);
  background: var(--kb-reading-surface-solid);
}
.native-mm-hint {
  font-size: 11.5px;
  color: var(--kb-ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.native-mm-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--kb-scrim);
}
.native-mm-modal {
  display: flex;
  flex-direction: column;
  width: min(94vw, 1180px);
  height: min(88vh, 820px);
  border-radius: 28px;
  border: 0.5px solid var(--kb-hairline);
  background: var(--kb-reading-surface-solid);
  overflow: hidden;
}
.native-mm-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 0.5px solid var(--kb-hairline);
  background: var(--kb-well);
  font-size: 13px;
  font-weight: 600;
  color: var(--kb-ink);
}
.native-mm-modal-head button {
  height: 30px;
  padding: 0 12px;
  border-radius: 9999px;
  border: 0.5px solid var(--kb-hairline);
  background: var(--kb-reading-surface-solid);
  color: var(--kb-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.native-mm-modal-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
`;

function ensureStylesInjected(): void {
  if (document.getElementById('dontskb-mindmap-style')) return;
  const style = document.createElement('style');
  style.id = 'dontskb-mindmap-style';
  style.textContent = `${BUNDLED_MINDMAP_CSS}\n${HOST_CHROME_CSS}`;
  document.head.append(style);
}

function makeButton(label: string, ariaLabel?: string, className?: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  if (className) btn.className = className;
  return btn;
}

function createSurface(
  target: HTMLElement,
  state: {
    data: MindMapBlockData;
    editable: boolean;
    touchScrollPass: boolean;
    fullscreen: boolean;
  },
  callbacks: {
    onChange: (next: MindMapBlockData) => void;
    onUndo: () => void;
    onRedo: () => void;
    onToggleFullscreen: () => void;
  },
) {
  let destroyed = false;
  let controller: MindMapCanvasController | null = null;
  let selected: MindMapSelectedNode | null = null;
  let noteTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingNote: string | null = null;

  const stage = document.createElement('div');
  stage.className = 'native-mm-stage';
  if (state.fullscreen) {
    stage.style.flex = '1 1 auto';
    stage.style.height = 'auto';
  }
  const canvasEl = document.createElement('div');
  canvasEl.className = 'native-mm-canvas';
  canvasEl.setAttribute('role', 'region');
  canvasEl.setAttribute('aria-label', '思维导图画布');

  const zoomBar = document.createElement('div');
  zoomBar.className = 'native-mm-zoom';
  const zoomOutBtn = makeButton('−', '缩小画布');
  const zoomLabelBtn = makeButton('100%', '重置缩放为 100%');
  const zoomInBtn = makeButton('+', '放大画布');
  const fitBtn = makeButton('适应', '适应画布居中');
  const fullBtn = makeButton(state.fullscreen ? '退出' : '全屏', state.fullscreen ? '退出全屏' : '全屏编辑或查看');
  zoomBar.append(zoomOutBtn, zoomLabelBtn, zoomInBtn, fitBtn, fullBtn);
  stage.append(canvasEl, zoomBar);

  const footer = document.createElement('div');
  footer.className = 'native-mm-footer';
  const touchBar = document.createElement('div');
  touchBar.className = 'native-mm-touch-bar';
  const addChildBtn = makeButton('+ 子节点', '新增子节点');
  const addSiblingBtn = makeButton('+ 同级', '新增同级节点');
  const editNodeBtn = makeButton('编辑', '编辑节点文字');
  const focusNoteBtn = makeButton('备注', '编辑节点备注');
  const removeNodeBtn = makeButton('删除', '删除选中节点', 'is-danger');
  touchBar.append(addChildBtn, addSiblingBtn, editNodeBtn, focusNoteBtn, removeNodeBtn);

  const noteRow = document.createElement('div');
  noteRow.className = 'native-mm-note-row';
  const nodeChip = document.createElement('span');
  nodeChip.className = 'native-mm-node-chip';
  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.className = 'native-mm-note-input';
  noteInput.maxLength = MINDMAP_MAX_NOTE_LENGTH;
  noteInput.placeholder = '给当前节点添加一句行文备注…';
  noteInput.setAttribute('aria-label', '节点备注');
  const readOnlyNoteText = document.createElement('span');
  readOnlyNoteText.className = 'native-mm-hint';
  readOnlyNoteText.style.color = 'var(--kb-ink-2)';
  readOnlyNoteText.style.whiteSpace = 'normal';
  const emptyHint = document.createElement('span');
  emptyHint.className = 'native-mm-hint';
  emptyHint.textContent = '点击节点可选中 · Tab 加子节点 · Enter 加同级 · 双击改字';

  noteRow.append(nodeChip, noteInput, readOnlyNoteText, emptyHint);
  footer.append(touchBar, noteRow);
  target.replaceChildren(stage, footer);

  function flushNote(): void {
    if (noteTimer !== null) {
      clearTimeout(noteTimer);
      noteTimer = null;
    }
    if (pendingNote !== null && controller) {
      const value = pendingNote;
      pendingNote = null;
      controller.updateSelectedNote(value);
    }
  }

  function renderFooter(): void {
    const sel = selected;
    if (state.editable) {
      footer.hidden = false;
      const hasSel = sel !== null;
      touchBar.classList.toggle('is-visible', hasSel);
      addSiblingBtn.hidden = !sel || sel.isRoot;
      removeNodeBtn.hidden = !sel || sel.isRoot;
      nodeChip.hidden = !hasSel;
      noteInput.hidden = !hasSel;
      readOnlyNoteText.hidden = true;
      emptyHint.hidden = hasSel;
      if (sel) {
        nodeChip.textContent = sel.text;
        if (document.activeElement !== noteInput) {
          noteInput.value = sel.note;
        }
      }
    } else {
      const hasNote = sel !== null && sel.note.trim().length > 0;
      footer.hidden = !hasNote;
      touchBar.classList.remove('is-visible');
      nodeChip.hidden = !hasNote;
      noteInput.hidden = true;
      emptyHint.hidden = true;
      readOnlyNoteText.hidden = !hasNote;
      if (hasNote && sel) {
        nodeChip.textContent = sel.text;
        readOnlyNoteText.textContent = sel.note;
      }
    }
  }

  zoomOutBtn.addEventListener('click', () => controller?.zoomOut());
  zoomInBtn.addEventListener('click', () => controller?.zoomIn());
  zoomLabelBtn.addEventListener('click', () => controller?.resetZoom());
  fitBtn.addEventListener('click', () => controller?.fit());
  fullBtn.addEventListener('click', () => {
    flushNote();
    callbacks.onToggleFullscreen();
  });

  addChildBtn.addEventListener('click', () => void controller?.addChildToSelected());
  addSiblingBtn.addEventListener('click', () => void controller?.addSiblingToSelected());
  editNodeBtn.addEventListener('click', () => void controller?.beginEditSelected());
  focusNoteBtn.addEventListener('click', () => noteInput.focus());
  removeNodeBtn.addEventListener('click', () => void controller?.removeSelected());

  const scheduleNote = (value: string, composing: boolean) => {
    if (!state.editable || !selected || composing) return;
    pendingNote = value;
    if (noteTimer !== null) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      noteTimer = null;
      flushNote();
    }, 250);
  };
  noteInput.addEventListener('input', event =>
    scheduleNote(noteInput.value, Boolean((event as InputEvent).isComposing)),
  );
  noteInput.addEventListener('compositionend', () => scheduleNote(noteInput.value, false));
  noteInput.addEventListener('blur', () => flushNote());
  noteInput.addEventListener('keydown', event => {
    if (isImeComposing(event)) return;
    if (event.key === 'Enter' || event.key === 'Escape') {
      flushNote();
      noteInput.blur();
    }
  });

  renderFooter();

  const resolved = resolveWorkspaceMindMapTheme(canvasEl);
  void mountBundledMindMapCanvas(canvasEl, {
    data: state.data,
    editable: state.editable,
    theme: resolved.tokens,
    isDark: resolved.isDark,
    touchScrollPass: state.touchScrollPass,
    onChange: next => {
      state.data = next;
      callbacks.onChange(next);
    },
    onSelectNode: nextSel => {
      if (destroyed) return;
      flushNote();
      selected = nextSel;
      renderFooter();
    },
    onScaleChange: nextScale => {
      if (!destroyed) zoomLabelBtn.textContent = `${Math.round(nextScale * 100)}%`;
    },
    onUndo: callbacks.onUndo,
    onRedo: callbacks.onRedo,
  }).then(instance => {
    if (destroyed) {
      instance.destroy();
      return;
    }
    controller = instance;
    zoomLabelBtn.textContent = `${Math.round(instance.getScale() * 100)}%`;
  });

  return {
    updateData(next: MindMapBlockData) {
      state.data = next;
      controller?.updateData(next);
    },
    refreshTheme() {
      const nextTheme = resolveWorkspaceMindMapTheme(canvasEl);
      controller?.updateTheme(nextTheme.tokens, nextTheme.isDark);
    },
    setEditable(nextEditable: boolean) {
      state.editable = nextEditable;
      controller?.setEditable(nextEditable);
      renderFooter();
    },
    destroy() {
      destroyed = true;
      flushNote();
      controller?.destroy();
      controller = null;
    },
  };
}

function mountNativeMindMap(container: HTMLElement, options: NativeMindMapMountOptions): NativeMindMapInstance {
  ensureStylesInjected();
  let destroyed = false;
  let currentData = options.data;
  let currentEditable = options.editable;
  let modalBackdrop: HTMLElement | null = null;
  let inlineSurface: ReturnType<typeof createSurface> | null = null;
  let modalSurface: ReturnType<typeof createSurface> | null = null;

  const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const wrap = document.createElement('div');
  wrap.className = `native-mm-wrap${options.fixedHeight ? ' is-fixed' : ''}`;
  container.replaceChildren(wrap);

  const openInline = () => {
    if (destroyed) return;
    inlineSurface?.destroy();
    inlineSurface = createSurface(
      wrap,
      { data: currentData, editable: currentEditable, touchScrollPass: isCoarse, fullscreen: false },
      {
        onChange: next => {
          currentData = next;
          options.onChange(next);
        },
        onUndo: options.onUndo,
        onRedo: options.onRedo,
        onToggleFullscreen: () => openModal(),
      },
    );
  };

  const closeModal = () => {
    modalSurface?.destroy();
    modalSurface = null;
    modalBackdrop?.remove();
    modalBackdrop = null;
    if (!destroyed) openInline();
  };

  const openModal = () => {
    if (destroyed || modalBackdrop) return;
    inlineSurface?.destroy();
    inlineSurface = null;
    wrap.textContent = '';
    const placeholder = document.createElement('div');
    placeholder.className = 'native-mm-stage';
    placeholder.style.display = 'flex';
    placeholder.style.alignItems = 'center';
    placeholder.style.justifyContent = 'center';
    placeholder.style.fontSize = '12px';
    placeholder.style.color = 'var(--kb-ink-2)';
    placeholder.textContent = currentEditable ? '正在全屏窗口中编辑思维导图…' : '正在全屏窗口中查看思维导图…';
    wrap.append(placeholder);

    modalBackdrop = document.createElement('div');
    modalBackdrop.className = 'native-mm-modal-backdrop';
    const modal = document.createElement('div');
    modal.className = 'native-mm-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '全屏思维导图');

    const head = document.createElement('div');
    head.className = 'native-mm-modal-head';
    const title = document.createElement('span');
    title.textContent = `${currentData.root.text} · ${currentData.nodeCount} 个节点`;
    const headActions = document.createElement('div');
    headActions.style.display = 'flex';
    headActions.style.gap = '8px';
    if (currentEditable) {
      const layoutBtn = makeButton(currentData.layout === 'both' ? '切为向右大纲' : '切为双向发散');
      layoutBtn.addEventListener('click', () => {
        const nextLayout: MindMapLayout = currentData.layout === 'both' ? 'right' : 'both';
        currentData = { ...currentData, layout: nextLayout };
        layoutBtn.textContent = nextLayout === 'both' ? '切为向右大纲' : '切为双向发散';
        options.onLayoutChange(nextLayout);
      });
      headActions.append(layoutBtn);
    }
    const closeBtn = makeButton('完成', '关闭全屏思维导图');
    closeBtn.addEventListener('click', closeModal);
    headActions.append(closeBtn);
    head.append(title, headActions);

    const body = document.createElement('div');
    body.className = 'native-mm-modal-body';
    modal.append(head, body);
    modalBackdrop.append(modal);
    modalBackdrop.addEventListener('click', event => {
      if (event.target === modalBackdrop) closeModal();
    });
    document.body.append(modalBackdrop);

    modalSurface = createSurface(
      body,
      { data: currentData, editable: currentEditable, touchScrollPass: false, fullscreen: true },
      {
        onChange: next => {
          currentData = next;
          title.textContent = `${next.root.text} · ${next.nodeCount} 个节点`;
          options.onChange(next);
        },
        onUndo: options.onUndo,
        onRedo: options.onRedo,
        onToggleFullscreen: closeModal,
      },
    );
  };

  openInline();

  return {
    updateData(next) {
      currentData = next;
      inlineSurface?.updateData(next);
      modalSurface?.updateData(next);
    },
    refreshTheme() {
      inlineSurface?.refreshTheme();
      modalSurface?.refreshTheme();
    },
    setEditable(nextEditable) {
      currentEditable = nextEditable;
      inlineSurface?.setEditable(nextEditable);
      modalSurface?.setEditable(nextEditable);
    },
    setFixedHeight(fixed) {
      wrap.classList.toggle('is-fixed', fixed);
    },
    destroy() {
      destroyed = true;
      modalSurface?.destroy();
      modalSurface = null;
      modalBackdrop?.remove();
      modalBackdrop = null;
      inlineSurface?.destroy();
      inlineSurface = null;
      wrap.remove();
    },
  };
}

Object.assign(window, {
  dontskbMindMapMount: mountNativeMindMap,
});
