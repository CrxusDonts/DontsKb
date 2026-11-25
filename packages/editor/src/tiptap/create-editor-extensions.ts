import { Extension, type Extensions, findChildren, InputRule, wrappingInputRule } from '@tiptap/core';
import CharacterCount from '@tiptap/extension-character-count';
import FindAndReplace from '@tiptap/extension-find-and-replace';
import UniqueID from '@tiptap/extension-unique-id';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { BlockCommands, BlockHistoryBoundary } from './block-commands';
import { BLOCK_ID_NODE_TYPES, createBlockId } from './block-id';
import { BlockRangeSelection } from './block-range-selection';
import { CompositionCommit } from './composition-commit';
import { type ContentExtensionOptions, createContentExtensions } from './create-content-extensions';
import { CurrentBlockPlaceholder } from './current-block-placeholder';
import { EditingTrailingNode } from './editing-trailing-node';
import { ProgressiveSelectAll } from './progressive-select-all';

interface EditorExtensionOptions extends ContentExtensionOptions {
  createId?: () => string;
}

const CODE_INDENT = '  ';
const AUTO_WRAP_PAIRS: Record<string, readonly [string, string]> = {
  '`': ['`', '`'],
  '*': ['*', '*'],
  '~': ['~', '~'],
  '(': ['(', ')'],
  '"': ['"', '"'],
};

function coveredLineStarts(text: string, startOffset: number, endOffset: number): number[] {
  const firstLineStart = text.lastIndexOf('\n', Math.max(0, startOffset - 1)) + 1;
  const lastTarget = endOffset > firstLineStart && text[endOffset - 1] === '\n' ? endOffset - 1 : endOffset;
  const starts: number[] = [firstLineStart];
  let cursor = text.indexOf('\n', firstLineStart);
  while (cursor !== -1 && cursor < lastTarget) {
    starts.push(cursor + 1);
    cursor = text.indexOf('\n', cursor + 1);
  }
  return starts;
}

const WritingCraft = Extension.create({
  name: 'writingCraft',
  priority: 900,
  addInputRules() {
    const rules: InputRule[] = [];
    const taskItemType = this.editor.schema.nodes.taskItem;
    if (taskItemType) {
      rules.push(
        wrappingInputRule({
          find: /^\s*\[\s?\]\s$/,
          type: taskItemType,
          getAttributes: () => ({ checked: false }),
        }),
      );
    }
    const calloutType = this.editor.schema.nodes.callout;
    if (calloutType) {
      rules.push(
        new InputRule({
          find: /^:::(note|tip|warning)?\s$/,
          handler: ({ state, range, match }) => {
            const $from = state.doc.resolve(range.from);
            if ($from.parent.type.name !== 'paragraph' || $from.parentOffset !== 0) return null;
            for (let depth = $from.depth; depth > 0; depth -= 1) {
              if ($from.node(depth).type === calloutType) return null;
            }
            const kind = (match[1] as 'note' | 'tip' | 'warning' | undefined) ?? 'note';
            const tr = state.tr.delete(range.from, range.to);
            const blockRange = tr.doc.resolve(tr.mapping.map(range.from)).blockRange();
            if (!blockRange) return null;
            tr.wrap(blockRange, [{ type: calloutType, attrs: { kind } }]);
            return;
          },
        }),
      );
    }
    return rules;
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('writingCraft'),
        props: {
          handleKeyDown(view, event) {
            if (!view.editable || event.isComposing || view.composing || event.keyCode === 229) {
              return false;
            }
            if (event.metaKey || event.ctrlKey || event.altKey) {
              return false;
            }

            const { selection } = view.state;
            if (
              event.key === 'Tab' &&
              selection instanceof TextSelection &&
              selection.$from.parent.type.name === 'codeBlock' &&
              selection.$from.sameParent(selection.$to)
            ) {
              event.preventDefault();
              const blockStart = selection.$from.start();
              const text = selection.$from.parent.textContent;
              const startOffset = selection.$from.parentOffset;
              const endOffset = selection.$to.parentOffset;

              if (!event.shiftKey) {
                if (selection.empty) {
                  view.dispatch(view.state.tr.insertText(CODE_INDENT, selection.from, selection.to).scrollIntoView());
                  return true;
                }
                const starts = coveredLineStarts(text, startOffset, endOffset);
                const tr = view.state.tr;
                for (let index = starts.length - 1; index >= 0; index -= 1) {
                  const pos = blockStart + starts[index]!;
                  tr.insertText(CODE_INDENT, pos, pos);
                }
                const nextFrom = blockStart + startOffset + CODE_INDENT.length;
                const nextTo = blockStart + endOffset + CODE_INDENT.length * starts.length;
                tr.setSelection(TextSelection.create(tr.doc, nextFrom, nextTo));
                view.dispatch(tr.scrollIntoView());
                return true;
              }

              const starts = coveredLineStarts(text, startOffset, endOffset);
              const removals = starts.map(offset => {
                if (text.startsWith(CODE_INDENT, offset)) return { offset, length: CODE_INDENT.length };
                if (text[offset] === ' ' || text[offset] === '\t') return { offset, length: 1 };
                return { offset, length: 0 };
              });
              const totalRemoved = removals.reduce((sum, item) => sum + item.length, 0);
              if (totalRemoved === 0) {
                return true;
              }
              const tr = view.state.tr;
              for (let index = removals.length - 1; index >= 0; index -= 1) {
                const { offset, length } = removals[index]!;
                if (length > 0) {
                  tr.delete(blockStart + offset, blockStart + offset + length);
                }
              }
              const firstRemoval = removals[0]!;
              const nextStartOffset =
                startOffset - Math.min(firstRemoval.length, Math.max(0, startOffset - firstRemoval.offset));
              let endShift = 0;
              for (const { offset, length } of removals) {
                endShift += Math.min(length, Math.max(0, endOffset - offset));
              }
              const nextEndOffset = Math.max(nextStartOffset, endOffset - endShift);
              tr.setSelection(TextSelection.create(tr.doc, blockStart + nextStartOffset, blockStart + nextEndOffset));
              view.dispatch(tr.scrollIntoView());
              return true;
            }

            const pair = AUTO_WRAP_PAIRS[event.key];
            if (
              pair !== undefined &&
              selection instanceof TextSelection &&
              !selection.empty &&
              selection.$from.sameParent(selection.$to)
            ) {
              event.preventDefault();
              const [open, close] = pair;
              const { from, to } = selection;
              const tr = view.state.tr.insertText(close, to, to).insertText(open, from, from);
              tr.setSelection(TextSelection.create(tr.doc, from + open.length, to + open.length));
              view.dispatch(tr.scrollIntoView());
              return true;
            }

            return false;
          },
        },
      }),
    ];
  },
});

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
      trailingNode: false,
    }).extend({ name: 'editorBehaviors' }),
    EditingTrailingNode,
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
    WritingCraft,
    // 属性由共享内容契约定义；此处只负责生成 ID。
    UniqueID.extend({
      addGlobalAttributes: () => [],
      onCreate() {
        if (!this.options.updateDocument) return;
        const { view, state } = this.editor;
        const { tr, doc } = state;
        const { attributeName, generateID, types } = this.options;
        const targetTypes = Array.isArray(types) ? types : [...BLOCK_ID_NODE_TYPES];
        findChildren(doc, node => targetTypes.includes(node.type.name) && node.attrs[attributeName] == null).forEach(
          ({ node, pos }) => {
            tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              [attributeName]: generateID({ node, pos }),
            });
          },
        );
        if (!tr.steps.length) return;
        tr.setMeta('__uniqueIDTransaction', true);
        tr.setMeta('addToHistory', false);
        view.dispatch(tr);
      },
    }).configure({
      attributeName: 'blockId',
      types: [...BLOCK_ID_NODE_TYPES],
      generateID: () => (options.createId ?? createBlockId)(),
    }),
  ];
}
