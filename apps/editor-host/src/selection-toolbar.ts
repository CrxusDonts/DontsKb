import { type BlockConversion, EDITOR_COLORS, normalizeSafeLink } from '@dontskb/editor';
import { type Editor, isTextSelection } from '@tiptap/core';
import BubbleMenu from '@tiptap/extension-bubble-menu';
import type { SelectionBookmark, Transaction } from '@tiptap/pm/state';
import { EDITOR_AI_INTENTS } from '@dontskb/editor/browser/editor-ai-intents';
import { isImeComposing } from '@dontskb/editor/browser/ime';

type EditorAction = (editor: Editor) => void;
const textTypes: readonly [string, BlockConversion, number?][] = [
  ['正文', 'paragraph'],
  ['一级标题', 'heading', 1],
  ['二级标题', 'heading', 2],
  ['三级标题', 'heading', 3],
  ['无序列表', 'bulletList'],
  ['有序列表', 'orderedList'],
  ['待办列表', 'taskList'],
  ['引用', 'blockquote'],
];

export function bindSelectionToolbar(
  editor: () => Editor | undefined,
  isComposing: () => boolean,
  agentEnabled: () => boolean,
  askAgent: (text: string, from: number, to: number, prompt?: string) => void,
) {
  const group = document.createElement('div');
  group.className = 'selection-toolbar';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '文字格式');
  const details: HTMLDetailsElement[] = [];
  const activeStyles: [HTMLButtonElement, (editor: Editor) => boolean][] = [];
  let bookmark: SelectionBookmark | null = null;
  let linkComposing = false;
  let agentComposing = false;
  let agentRange: { bookmark: SelectionBookmark; text: string } | null = null;

  function currentEditor(): Editor | undefined {
    const current = editor();
    return current?.isEditable &&
      !current.isDestroyed &&
      !current.view.composing &&
      !isComposing() &&
      !linkComposing &&
      !agentComposing
      ? current
      : undefined;
  }

  function button(label: string, text: string, run: EditorAction, pressed?: (editor: Editor) => boolean) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.title = label;
    element.setAttribute('aria-label', label);
    element.addEventListener('pointerdown', event => event.preventDefault());
    element.addEventListener('click', () => {
      const current = currentEditor();
      if (current) run(current);
    });
    if (pressed) activeStyles.push([element, pressed]);
    return element;
  }

  function menu(label: string, text: string) {
    const dropdown = document.createElement('details');
    const toggle = document.createElement('summary');
    toggle.textContent = text;
    toggle.setAttribute('aria-label', label);
    toggle.addEventListener('pointerdown', event => event.preventDefault());
    const panel = document.createElement('div');
    panel.className = 'selection-panel';
    dropdown.append(toggle, panel);
    dropdown.addEventListener('toggle', () => {
      if (dropdown.open) {
        for (const other of details) if (other !== dropdown) other.open = false;
        closeLink();
      }
    });
    details.push(dropdown);
    group.append(dropdown);
    return panel;
  }

  const kind = menu('段落类型', '正文 ＋');
  for (const [label, type, level] of textTypes) {
    kind.append(
      button(label, label, current => {
        current.chain().focus().convertSelectedBlocks(type, level).run();
        close();
      }),
    );
  }
  kind.append(
    button('代码块', '代码块', current => {
      current.chain().focus().setCodeBlock().run();
      close();
    }),
  );
  group.append(
    button(
      '加粗',
      'B',
      e => e.chain().focus().toggleBold().run(),
      e => e.isActive('bold'),
    ),
    button(
      '斜体',
      'I',
      e => e.chain().focus().toggleItalic().run(),
      e => e.isActive('italic'),
    ),
    button(
      '下划线',
      'U',
      e => e.chain().focus().toggleUnderline().run(),
      e => e.isActive('underline'),
    ),
    button(
      '删除线',
      'S',
      e => e.chain().focus().toggleStrike().run(),
      e => e.isActive('strike'),
    ),
    button(
      '行内代码',
      '< >',
      e => e.chain().focus().toggleCode().run(),
      e => e.isActive('code'),
    ),
  );

  const agent = menu('选区询问 Agent', 'Agent');
  agent.classList.add('selection-agent');
  const agentMenu = agent.closest('details')!;
  const prompt = document.createElement('input');
  prompt.type = 'text';
  prompt.maxLength = 2000;
  prompt.placeholder = '告诉 AI 如何处理选中内容…';
  prompt.setAttribute('aria-label', '向 AI 输入处理指令');
  const send = document.createElement('button');
  send.type = 'submit';
  send.textContent = '发送';
  send.setAttribute('aria-label', '发送 AI 指令');
  send.disabled = true;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const form = document.createElement('form');
  form.className = 'selection-agent-form';
  form.append(prompt, send, status);
  agent.append(form);

  function clearAgentPrompt() {
    prompt.value = '';
    status.textContent = '';
    send.disabled = true;
    agentRange = null;
    agentComposing = false;
  }

  function placeAgentPanel() {
    if (!agentMenu.open) return;
    const margin = 8;
    const gap = 4;
    const { left, top, bottom } = group.getBoundingClientRect();
    agent.style.maxHeight = '';
    const height = agent.offsetHeight;
    const above = top - gap - margin;
    const below = window.innerHeight - bottom - gap - margin;
    const flip = height > below && above > below;
    const usedHeight = Math.max(0, Math.min(height, flip ? above : below));
    agent.style.maxHeight = `${usedHeight}px`;
    agent.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - agent.offsetWidth - margin))}px`;
    agent.style.top = `${Math.max(margin, flip ? top - gap - usedHeight : bottom + gap)}px`;
  }

  agentMenu.addEventListener('toggle', () => {
    clearAgentPrompt();
    const current = currentEditor();
    if (!agentMenu.open || !current || !agentEnabled()) return;
    const { selection, doc } = current.state;
    agentRange = {
      bookmark: selection.getBookmark(),
      text: doc.textBetween(selection.from, selection.to, '\n'),
    };
    placeAgentPanel();
    prompt.focus({ preventScroll: true });
  });
  prompt.addEventListener('input', () => {
    send.disabled = !prompt.value.trim();
    status.textContent = '';
  });
  prompt.addEventListener('compositionstart', () => (agentComposing = true));
  prompt.addEventListener('compositionend', () => (agentComposing = false));
  prompt.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || isImeComposing(event) || agentComposing) return;
    event.preventDefault();
    form.requestSubmit();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const current = currentEditor();
    const text = prompt.value.trim();
    if (!current || !agentRange || !agentEnabled() || !text || text.length > prompt.maxLength) return;
    const selected = agentRange.bookmark.resolve(current.state.doc);
    if (
      !isTextSelection(selected) ||
      selected.empty ||
      current.state.doc.textBetween(selected.from, selected.to, '\n') !== agentRange.text
    ) {
      status.textContent = '选区已变化，请重新选择后再试。';
      placeAgentPanel();
      return;
    }
    askAgent(agentRange.text, selected.from, selected.to, text);
    close();
  });

  function askAboutSelection(current: Editor, prompt?: string) {
    if (!agentEnabled()) return;
    const { from, to } = current.state.selection;
    if (from >= to) return;
    askAgent(current.state.doc.textBetween(from, to, '\n'), from, to, prompt);
    close();
  }
  agent.append(button('附加选区', '附加选区', current => askAboutSelection(current)));
  for (const { label, prompt } of EDITOR_AI_INTENTS) {
    agent.append(button(label, label, current => askAboutSelection(current, prompt)));
  }
  agent.addEventListener('keydown', event => {
    if (isImeComposing(event) || !currentEditor() || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const items = [prompt, ...agent.querySelectorAll<HTMLButtonElement>(':scope > button')];
    const index = items.findIndex(item => item === document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const offset = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + offset + items.length) % items.length].focus();
  });

  const colors = menu('文字色与高亮', '颜色');
  const colorRow = document.createElement('div');
  const highlightRow = document.createElement('div');
  colorRow.className = highlightRow.className = 'selection-swatches';
  colorRow.append(
    button(
      '默认文字色',
      'A',
      e => e.chain().focus().unsetMark('textColor').run(),
      e => !e.isActive('textColor'),
    ),
  );
  highlightRow.append(
    button(
      '无背景高亮',
      '×',
      e => e.chain().focus().unsetHighlight().run(),
      e => !e.isActive('highlight'),
    ),
  );
  for (const color of EDITOR_COLORS) {
    const textColor = button(
      `文字色：${color.name}`,
      'A',
      e => e.chain().focus().toggleMark('textColor', { color: color.text }).run(),
      e => e.isActive('textColor', { color: color.text }),
    );
    const highlight = button(
      `高亮：${color.name}`,
      '　',
      e => e.chain().focus().toggleHighlight({ color: color.background }).run(),
      e => e.isActive('highlight', { color: color.background }),
    );
    textColor.style.color = color.text;
    highlight.style.backgroundColor = color.background;
    colorRow.append(textColor);
    highlightRow.append(highlight);
  }
  colors.append(
    colorRow,
    highlightRow,
    button(
      '默认高亮',
      '默认高亮',
      e => e.chain().focus().toggleHighlight().run(),
      e => e.isActive('highlight') && !e.getAttributes('highlight').color,
    ),
  );

  const linkPanel = document.createElement('div');
  linkPanel.className = 'selection-panel selection-link';
  linkPanel.hidden = true;
  const address = document.createElement('input');
  address.type = 'text';
  address.placeholder = 'https://';
  address.setAttribute('aria-label', '链接地址');
  address.maxLength = 2048;
  const error = document.createElement('div');
  error.setAttribute('role', 'status');
  const linkButton = button('添加链接', '链接', current => {
    for (const dropdown of details) dropdown.open = false;
    bookmark = current.state.selection.getBookmark();
    address.value = current.getAttributes('link').href ?? '';
    error.textContent = '';
    linkPanel.hidden = false;
    address.focus({ preventScroll: true });
    address.select();
  });
  group.append(linkButton);
  group.append(
    button(
      '引用',
      '引用',
      e => e.chain().focus().toggleBlockquote().run(),
      e => e.isActive('blockquote'),
    ),
  );
  const more = menu('更多格式', '•••');
  const alignments = [
    ['左对齐', 'left'],
    ['居中对齐', 'center'],
    ['右对齐', 'right'],
  ] as const;
  for (const [label, value] of alignments) {
    more.append(
      button(
        label,
        label,
        e => {
          e.chain().focus().setTextAlign(value).run();
          close();
        },
        e => e.isActive({ textAlign: value }),
      ),
    );
  }
  more.append(
    button('清除文字格式', '清除文字格式', e => {
      e.chain().focus().unsetAllMarks().run();
      close();
    }),
  );

  function closeLink() {
    linkPanel.hidden = true;
    bookmark = null;
    linkComposing = false;
  }

  function close() {
    closeLink();
    clearAgentPrompt();
    for (const dropdown of details) dropdown.open = false;
  }

  function applyLink(current: Editor, remove = false) {
    if (!bookmark) return;
    const href = remove ? null : normalizeSafeLink(address.value);
    if (!remove && !href) {
      error.textContent = '请输入有效的 HTTP、HTTPS 或邮件链接';
      return;
    }
    const saved = bookmark.resolve(current.state.doc);
    if (!isTextSelection(saved) || saved.empty) {
      closeLink();
      current.view.focus();
      return;
    }
    const chain = current.chain().setTextSelection({ from: saved.from, to: saved.to }).focus();
    if (href) chain.setLink({ href }).run();
    else chain.unsetLink().run();
    closeLink();
    current.view.focus();
  }

  address.addEventListener('compositionstart', () => (linkComposing = true));
  address.addEventListener('compositionend', () => (linkComposing = false));
  address.addEventListener('keydown', event => {
    const current = currentEditor();
    if (!current || isImeComposing(event) || event.key !== 'Enter') return;
    event.preventDefault();
    applyLink(current);
  });
  linkPanel.append(
    address,
    error,
    button('应用链接', '应用', current => applyLink(current)),
    button('移除链接', '移除', current => applyLink(current, true)),
  );
  group.append(linkPanel);
  group.addEventListener('keydown', event => {
    const current = currentEditor();
    if (!current || isImeComposing(event) || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
    current.view.focus();
  });

  function refresh(transaction?: Transaction) {
    if (transaction && bookmark) bookmark = bookmark.map(transaction.mapping);
    if (transaction && agentRange) agentRange.bookmark = agentRange.bookmark.map(transaction.mapping);
    const current = editor();
    if (!current) return;
    if (agent.parentElement) agent.parentElement.hidden = !agentEnabled();
    for (const [element, pressed] of activeStyles) element.setAttribute('aria-pressed', `${pressed(current)}`);
    const label = current.isActive('link') ? '编辑链接' : '添加链接';
    linkButton.title = label;
    linkButton.setAttribute('aria-label', label);
  }

  return {
    extension: BubbleMenu.configure({
      element: group,
      pluginKey: 'selectionToolbar',
      updateDelay: 0,
      shouldShow: ({ editor, view, state, from, to }) =>
        editor.isEditable &&
        isTextSelection(state.selection) &&
        from < to &&
        state.doc.textBetween(from, to).trim().length > 0 &&
        !isComposing() &&
        (view.hasFocus() || group.contains(document.activeElement) || !linkPanel.hidden),
      options: { placement: 'top', offset: 8, onShow: () => refresh(), onUpdate: placeAgentPanel, onHide: close },
    }),
    refresh,
    close,
  };
}
