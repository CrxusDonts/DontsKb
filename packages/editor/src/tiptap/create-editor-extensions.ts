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
    // The content factory owns all nodes and marks, including caller-provided NodeViews.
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
    // Attributes come from the shared content contract; only generation runs here.
    UniqueID.extend({ addGlobalAttributes: () => [] }).configure({
      attributeName: 'blockId',
      types: [...BLOCK_ID_NODE_TYPES],
      generateID: () => (options.createId ?? createBlockId)(),
    }),
  ];
}
