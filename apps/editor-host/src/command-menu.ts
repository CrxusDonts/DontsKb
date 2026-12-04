import {
  filterSlashItems,
  insertInternalLink,
  menuTriggerAtSelection,
  runSlashCommand,
  type SlashItem,
  type SlashSession,
} from '@dontskb/editor';
import { EDITOR_AI_INTENTS, type EditorAiIntent } from '@dontskb/editor/browser/editor-ai-intents';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import type { Editor } from '@tiptap/core';

type MenuState = { kind: 'slash' | 'link'; from: number; to: number; query: string };
type LinkItem = { documentId: string; label: string };

export interface CommandMenuOptions {
  rootElement: HTMLElement;
  getEditor: () => Editor | undefined;
  isComposing: () => boolean;
  isAgentEnabled: () => boolean;
  emit: (type: string, fields?: Record<string, unknown>) => void;
  onPickAsset: (editor: Editor, kind: 'image' | 'attachment', slash: SlashSession) => void;
  onOpenHtml: (editor: Editor, slash: SlashSession) => void;
  onAskAgent: (text: string, from: number, to: number, prompt?: string, allowEmpty?: boolean) => void;
}

export interface CommandMenuController {
  isOpen: () => boolean;
  close: () => void;
  reset: () => void;
  update: () => void;
  place: () => void;
  receiveDocumentResults: (requestId: number | undefined, items: unknown) => void;
}

export function createCommandMenu(options: CommandMenuOptions): CommandMenuController {
  const { rootElement, getEditor, isComposing, isAgentEnabled, emit, onPickAsset, onOpenHtml, onAskAgent } = options;

  let menuState: MenuState | undefined;
  let selectedIndex = 0;
  let linkResults: LinkItem[] = [];
  let linkRequest = 0;
  let lastLinkQuery: string | undefined;
  let suppressedMenu: string | undefined;

  const menu = document.createElement('div');
  menu.id = 'command-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  document.body.append(menu);

  function close(): void {
    menu.hidden = true;
    menuState = undefined;
    linkResults = [];
    lastLinkQuery = undefined;
  }

  function menuAtCursor(): MenuState | undefined {
    const editor = getEditor();
    if (!editor?.isEditable || isComposing() || editor.view.composing) return undefined;
    const match = menuTriggerAtSelection(editor);
    if (!match) return undefined;
    return {
      kind: match.kind === 'internalLink' ? 'link' : 'slash',
      from: match.session.from,
      to: match.session.to,
      query: match.query,
    };
  }

  function currentSlashItems(state: MenuState): SlashItem[] {
    return filterSlashItems(state.query, isAgentEnabled());
  }

  function place(): void {
    const state = menuState;
    const editor = getEditor();
    if (!state || !editor) return;
    const caret = editor.view.coordsAtPos(state.from);
    const left = Math.max(8, Math.min(caret.left, window.innerWidth - 310));
    const below = window.innerHeight - caret.bottom >= 220;
    menu.style.left = `${left}px`;
    menu.style.top = below
      ? `${caret.bottom + 6}px`
      : `${Math.max(8, caret.top - Math.min(menu.offsetHeight, 320) - 6)}px`;
  }

  function chooseMenu(index: number, intent?: EditorAiIntent): void {
    const state = menuState;
    const editor = getEditor();
    if (!state || !editor || !editor.isEditable) return;
    const current = menuAtCursor();
    if (
      !current ||
      current.kind !== state.kind ||
      current.from !== state.from ||
      current.to !== state.to ||
      current.query !== state.query
    ) {
      close();
      return;
    }
    if (state.kind === 'link') {
      const item = linkResults[index];
      if (!item) return;
      close();
      insertInternalLink(editor, item, state);
      return;
    }
    const item = currentSlashItems(state)[index];
    if (!item) return;
    close();
    runSlashCommand(
      editor,
      item.id,
      state,
      (kind, slash) => onPickAsset(editor, kind, slash),
      slash => onOpenHtml(editor, slash),
      isAgentEnabled()
        ? () => {
            const { $from } = editor.state.selection;
            onAskAgent($from.parent.textContent.trim(), $from.start(), $from.end(), intent?.prompt, true);
          }
        : undefined,
    );
  }

  function renderMenu(): void {
    const state = menuState;
    if (!state || !getEditor()) return;
    const items = state.kind === 'slash' ? currentSlashItems(state) : linkResults;
    selectedIndex = Math.max(0, Math.min(selectedIndex, items.length - 1));
    menu.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'command-heading';
    heading.textContent = state.kind === 'slash' ? '插入区块' : '链接到页面';
    menu.append(heading);
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = state.kind === 'link' ? '搜索页面…' : '没有匹配的区块';
      menu.append(empty);
    }
    items.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(index === selectedIndex));
      const title = document.createElement('span');
      title.className = 'command-label';
      title.textContent = option.label;
      button.append(title);
      if ('description' in option) {
        const description = document.createElement('span');
        description.className = 'command-description';
        description.textContent = option.description;
        button.append(description);
      }
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => chooseMenu(index));
      menu.append(button);
      if ('id' in option && option.id === 'ask-ai') {
        const intents = document.createElement('div');
        intents.className = 'command-ai-intents';
        intents.setAttribute('role', 'group');
        intents.setAttribute('aria-label', '快捷 AI 意图');
        for (const intent of EDITOR_AI_INTENTS) {
          const preset = document.createElement('button');
          preset.type = 'button';
          preset.textContent = intent.label;
          preset.addEventListener('mousedown', event => event.preventDefault());
          preset.addEventListener('click', () => chooseMenu(index, intent));
          intents.append(preset);
        }
        menu.append(intents);
      }
    });
    menu.hidden = false;
    place();
    menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  function update(): void {
    const next = menuAtCursor();
    if (!next) {
      close();
      suppressedMenu = undefined;
      return;
    }
    const identity = `${next.kind}:${next.from}:${next.to}:${next.query}`;
    if (identity === suppressedMenu) return;
    const changed =
      !menuState || menuState.kind !== next.kind || menuState.from !== next.from || menuState.query !== next.query;
    menuState = next;
    if (changed) selectedIndex = 0;
    if (next.kind === 'link' && lastLinkQuery !== next.query) {
      linkResults = [];
      lastLinkQuery = next.query;
      const requestId = ++linkRequest;
      emit('searchDocuments', { requestId, query: next.query });
    }
    if (changed) renderMenu();
    else place();
  }

  rootElement.addEventListener(
    'keydown',
    event => {
      if (!menuState || menu.hidden || isComposing() || isImeComposing(event)) return;
      const items = menu.querySelectorAll<HTMLButtonElement>('[role="option"]');
      if (event.key === 'Escape') {
        event.preventDefault();
        suppressedMenu = `${menuState.kind}:${menuState.from}:${menuState.to}:${menuState.query}`;
        close();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!items.length) return;
        items[selectedIndex]?.setAttribute('aria-selected', 'false');
        selectedIndex = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[selectedIndex]?.setAttribute('aria-selected', 'true');
        items[selectedIndex]?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && items.length) {
        event.preventDefault();
        chooseMenu(selectedIndex);
      }
    },
    true,
  );

  window.addEventListener('scroll', place, true);

  return {
    isOpen: () => Boolean(menuState && !menu.hidden),
    close,
    reset() {
      close();
      suppressedMenu = undefined;
    },
    update,
    place,
    receiveDocumentResults(requestId, items) {
      if (requestId !== linkRequest || menuState?.kind !== 'link' || !Array.isArray(items)) return;
      linkResults = items
        .filter(
          (item): item is LinkItem =>
            typeof item === 'object' &&
            item !== null &&
            typeof item.documentId === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.documentId) &&
            typeof item.label === 'string' &&
            item.label.trim().length > 0,
        )
        .slice(0, 50);
      renderMenu();
    },
  };
}
