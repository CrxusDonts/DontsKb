import type { Extensions } from '@tiptap/core';
import CharacterCount from '@tiptap/extension-character-count';
import FindAndReplace from '@tiptap/extension-find-and-replace';
import UniqueID from '@tiptap/extension-unique-id';
import StarterKit from '@tiptap/starter-kit';
import { BlockCommands, BlockHistoryBoundary } from './block-commands';
import { BLOCK_ID_NODE_TYPES, createBlockId } from './block-id';
import { BlockRangeSelection } from './block-range-selection';
import { CompositionCommit } from './composition-commit';
import { type ContentExtensionOptions, createContentExtensions } from './create-content-extensions';
import { CurrentBlockPlaceholder } from './current-block-placeholder';
import { ProgressiveSelectAll } from './progressive-select-all';

interface EditorExtensionOptions extends ContentExtensionOptions {
  createId?: () => string;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
  return [
    ...createContentExtensions(options),
    // 所有节点和标记都由内容扩展工厂提供，包括调用方传入的 NodeView。
    StarterKit.configure({
      document: false,
      text: false,
      paragraph: false,
      heading: false,
      blockquote: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      codeBlock: false,
      hardBreak: false,
      horizontalRule: false,
      bold: false,
      italic: false,
      strike: false,
      code: false,
      underline: false,
      link: false,
    }).extend({ name: 'editorBehaviors' }),
    CurrentBlockPlaceholder.configure({
      placeholder: ({ node }) => (node.type.name === 'detailsSummary' ? '折叠块标题' : '输入 /打开命令菜单…'),
      showOnlyCurrent: true,
      includeChildren: true,
    }),
    CharacterCount,
    FindAndReplace.configure({ searchDebounceMs: 0, injectCSS: false }),
    CompositionCommit,
    ProgressiveSelectAll,
    BlockCommands,
    BlockHistoryBoundary,
    BlockRangeSelection,
    // 属性由共享内容契约定义；此处只负责生成 ID。
    UniqueID.extend({ addGlobalAttributes: () => [] }).configure({
      attributeName: 'blockId',
      types: [...BLOCK_ID_NODE_TYPES],
      generateID: () => (options.createId ?? createBlockId)(),
    }),
  ];
}
