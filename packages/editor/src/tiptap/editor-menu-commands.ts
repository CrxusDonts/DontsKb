import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { createBlockId } from './block-id';
import { NodeSelection } from '@tiptap/pm/state';
import type { SlashItemId } from './slash-items';

export interface SlashSession {
  from: number;
  to: number;
}
export interface InternalLinkSession {
  from: number;
  to: number;
}
export function canStartSlash(editor: Editor, trigger: string): boolean {
  const { selection } = editor.state;
  const $from = selection.$from;
  if (!editor.isEditable || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return false;
  }
  if (trigger === '/' || trigger === '／') {
    return true;
  }
  if (trigger === '、') {
    return selection.empty && $from.parentOffset === 0;
  }
  return false;
}

export function slashTextInRange(editor: Editor, session: SlashSession): string | null {
  const { doc } = editor.state;
  if (!editor.isEditable || session.from < 0 || session.to <= session.from || session.to > doc.content.size) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent || $from.parent.type.spec.code) {
    return null;
  }
  const trigger = doc.textBetween(session.from, session.from + 1, '', '');
  if (trigger !== '/' && trigger !== '／' && !(trigger === '、' && $from.parentOffset === 0)) {
    return null;
  }

  return doc.textBetween(session.from + 1, session.to, '', '');
}

export function slashQuery(editor: Editor, session: SlashSession): string | null {
  const { selection } = editor.state;
  if (!selection.empty || selection.from < session.from + 1 || selection.from > session.to) {
    return null;
  }
  return slashTextInRange(editor, session);
}

export function internalLinkTextInRange(editor: Editor, session: InternalLinkSession): string | null {
  const { doc } = editor.state;
  if (!editor.isEditable || session.from < 0 || session.to < session.from + 2 || session.to > doc.content.size) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent || $from.parent.type.spec.code) {
    return null;
  }
  const prefix = doc.textBetween(session.from, session.from + 2, '', '');
  if (prefix !== '[[' && prefix !== '【【') {
    return null;
  }

  return doc.textBetween(session.from + 2, session.to, '', '');
}

export function internalLinkQuery(editor: Editor, session: InternalLinkSession): string | null {
  const { selection } = editor.state;
  if (!selection.empty || selection.from < session.from + 2 || selection.from > session.to) {
    return null;
  }
  return internalLinkTextInRange(editor, session);
}

export function canStartInternalLink(editor: Editor, trigger: '[' | '【' = '['): boolean {
  const { doc, selection } = editor.state;
  if (!selection.empty || selection.from <= 0 || selection.$from.parent.type.spec.code) {
    return false;
  }
  const previousPosition = selection.from - 1;
  const $previous = doc.resolve(previousPosition);
  if (!$previous.parent.isTextblock || $previous.parent !== selection.$from.parent) {
    return false;
  }
  return doc.textBetween(previousPosition, selection.from, '', '') === trigger;
}

export function detectComposedMenuTrigger(
  editor: Editor,
): { kind: 'slash'; session: SlashSession } | { kind: 'internalLink'; session: InternalLinkSession } | null {
  const { selection } = editor.state;
  const $from = selection.$from;
  if (!editor.isEditable || !selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return null;
  }
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '', '');
  if (textBefore.endsWith('【【') || textBefore.endsWith('[[')) {
    return { kind: 'internalLink', session: { from: selection.from - 2, to: selection.from } };
  }
  if (textBefore.endsWith('／') || textBefore.endsWith('/')) {
    return { kind: 'slash', session: { from: selection.from - 1, to: selection.from } };
  }
  if (textBefore === '、') {
    return { kind: 'slash', session: { from: selection.from - 1, to: selection.from } };
  }
  return null;
}

export type MenuTriggerMatch =
  | { kind: 'slash'; session: SlashSession; query: string }
  | { kind: 'internalLink'; session: InternalLinkSession; query: string };

/** 检测当前选区前方的 Slash（`/`、`／`、`、`）或内部链接（`[[`、`【【`）触发会话与查询词。 */
export function menuTriggerAtSelection(editor: Editor): MenuTriggerMatch | null {
  const { selection } = editor.state;
  const { $from } = selection;
  if (!editor.isEditable || !selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return null;
  }
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\ufffc');
  const linkOffset = Math.max(before.lastIndexOf('[['), before.lastIndexOf('【【'));
  if (linkOffset !== -1) {
    const rawQuery = before.slice(linkOffset + 2);
    if (rawQuery.length <= 80 && !/[\[\]【】\n]/.test(rawQuery)) {
      const session: InternalLinkSession = {
        from: selection.from - (before.length - linkOffset),
        to: selection.from,
      };
      const query = internalLinkQuery(editor, session);
      if (query !== null) return { kind: 'internalLink', session, query };
    }
  }
  const slashMatch = /(?:^|\s)([\/／][^\s\/／]{0,40}|、[^\s]{0,40})$/.exec(before);
  if (slashMatch?.[1]) {
    const session: SlashSession = { from: selection.from - slashMatch[1].length, to: selection.from };
    const query = slashQuery(editor, session);
    if (query !== null) return { kind: 'slash', session, query };
  }
  return null;
}

const RICH_BLOCK_TEMPLATES: Record<
  'rich-chart' | 'rich-metrics' | 'rich-timeline' | 'rich-tabs' | 'rich-mindmap',
  { language: string; source: string }
> = {
  'rich-chart': {
    language: 'dontskb-chart',
    source: JSON.stringify(
      {
        type: 'bar',
        title: '月度趋势示例',
        unit: '次',
        data: [
          { label: '一月', value: 42 },
          { label: '二月', value: 68 },
          { label: '三月', value: 95 },
        ],
      },
      null,
      2,
    ),
  },
  'rich-metrics': {
    language: 'dontskb-metrics',
    source: JSON.stringify(
      {
        title: '核心指标概览',
        columns: 3,
        items: [
          { label: '活跃用户', value: '1,280', delta: '+12%', trend: 'up' },
          { label: '完成率', value: '94.5%', delta: '+2.1%', trend: 'up' },
          { label: '平均耗时', value: '180ms', delta: '-15ms', trend: 'neutral' },
        ],
      },
      null,
      2,
    ),
  },
  'rich-timeline': {
    language: 'dontskb-timeline',
    source: JSON.stringify(
      {
        title: '阶段推进计划',
        items: [
          { time: '第 1 周', title: '需求确认', summary: '对齐范围与数据结构', status: 'done' },
          { time: '第 2 周', title: '核心实现', summary: '完成前后端联调', status: 'active' },
          { time: '第 3 周', title: '验收发布', summary: '回归测试与文档更新', status: 'upcoming' },
        ],
      },
      null,
      2,
    ),
  },
  'rich-tabs': {
    language: 'dontskb-tabs',
    source: JSON.stringify(
      {
        title: '方案对比',
        tabs: [
          { label: '方案 A', summary: '稳妥渐进', items: ['改造成本低', '兼容现有流程'] },
          { label: '方案 B', summary: '结构升级', items: ['长期扩展性好', '需要同步迁移'] },
        ],
      },
      null,
      2,
    ),
  },
  'rich-mindmap': {
    language: 'dontskb-mindmap',
    source: [
      '# 文章主题',
      '## 开篇与问题',
      '- 读者痛点',
      '  > 用一个具体场景引出主题',
      '## 核心展开',
      '- 关键观点一',
      '- 关键观点二',
      '## 总结与行动',
      '- 核心结论',
    ].join('\n'),
  },
};

function insertRichTemplate(editor: Editor, id: keyof typeof RICH_BLOCK_TEMPLATES, session: SlashSession): boolean {
  const template = RICH_BLOCK_TEMPLATES[id];
  const code = editor.schema.nodes.codeBlock;
  if (!code) return false;
  const tr = closeHistory(editor.state.tr).delete(session.from, session.to);
  const $cursor = tr.doc.resolve(session.from);
  const block = $cursor.parent;
  const depth = $cursor.depth;
  const parent = $cursor.node(depth - 1);
  const index = $cursor.index(depth - 1);
  const replaceBlock = block.content.size === 0 && parent.canReplaceWith(index, index + 1, code);
  let position = $cursor.before(depth);
  const node = code.create(
    { language: template.language, blockId: replaceBlock ? block.attrs.blockId : createBlockId() },
    editor.schema.text(template.source),
  );
  if (replaceBlock) {
    tr.replaceWith(position, position + block.nodeSize, node);
  } else {
    // Preserve the surrounding prose and its block reference, including inside lists and tables.
    let container = depth - 1;
    while (
      container >= 0 &&
      !$cursor.node(container).canReplaceWith($cursor.indexAfter(container), $cursor.indexAfter(container), code)
    ) {
      container -= 1;
    }
    if (container < 0) return false;
    position = $cursor.after(container + 1);
    tr.insert(position, node);
  }
  tr.setSelection(NodeSelection.create(tr.doc, position));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

function currentTextBlockId(editor: Editor): string | undefined {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.isTextblock && typeof node.attrs.blockId === 'string') {
      return node.attrs.blockId;
    }
  }
  return undefined;
}

export function runSlashCommand(
  editor: Editor,
  itemId: SlashItemId,
  session: SlashSession,
  requestAsset: (kind: 'image' | 'attachment', session: SlashSession) => void,
  requestHtml?: (session: SlashSession) => void,
  requestAi?: () => void,
): boolean {
  if (!editor.isEditable || slashQuery(editor, session) === null) {
    return false;
  }

  if (itemId === 'image' || itemId === 'attachment') {
    requestAsset(itemId, session);
    return true;
  }
  if (itemId === 'html') {
    if (!requestHtml) return false;
    requestHtml(session);
    return true;
  }
  switch (itemId) {
    case 'rich-chart':
    case 'rich-metrics':
    case 'rich-timeline':
    case 'rich-tabs':
    case 'rich-mindmap':
      return insertRichTemplate(editor, itemId, session);
  }
  const blockId = currentTextBlockId(editor);
  const chain = editor.chain().focus().deleteRange({ from: session.from, to: session.to });
  const idAttributes = blockId === undefined ? {} : { blockId };

  switch (itemId) {
    case 'ask-ai':
      if (!requestAi) return false;
      if (!chain.run()) return false;
      requestAi();
      return true;
    case 'paragraph':
      return chain.setNode('paragraph', idAttributes).run();
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
      return chain.setNode('heading', { level: Number(itemId.at(-1)), ...idAttributes }).run();
    case 'bullet-list':
      return chain.toggleBulletList().run();
    case 'ordered-list':
      return chain.toggleOrderedList().run();
    case 'task-list':
      return chain.toggleTaskList().run();
    case 'quote':
      return chain.toggleBlockquote().run();
    case 'diagram':
      return chain.insertContent({ type: 'diagram' }).run();
    case 'columns-2':
      return chain.setColumns(2).run();
    case 'columns-3':
      return chain.setColumns(3).run();
    case 'details':
      return chain.setDetails().run();
    case 'table':
      return chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case 'callout':
      return chain.wrapIn('callout', { kind: 'note' }).run();
    case 'mermaid':
      return chain.setCodeBlock({ language: 'mermaid', ...idAttributes }).run();
    case 'code-block':
      return chain.setNode('codeBlock', idAttributes).run();
    case 'divider':
      return chain.setHorizontalRule().run();
  }
}

export function insertInternalLink(
  editor: Editor,
  item: { documentId: string; label: string },
  session: InternalLinkSession,
): boolean {
  if (!editor.isEditable || internalLinkQuery(editor, session) === null) {
    return false;
  }
  return editor
    .chain()
    .focus()
    .deleteRange({ from: session.from, to: session.to })
    .insertInternalLink({
      targetDocumentId: item.documentId,
      targetBlockId: null,
      label: item.label,
    })
    .run();
}
