import { TextColor } from './text-color';
import CharacterCount from '@tiptap/extension-character-count';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import UniqueID from '@tiptap/extension-unique-id';
import StarterKit from '@tiptap/starter-kit';
import type { AnyExtension, Extensions } from '@tiptap/core';

import type { ContentSchemaVersion } from '../content-version';
import { normalizeSafeLink } from '../safe-link';
import { BLOCK_ID_NODE_TYPES, createBlockId } from './block-id';
import { AssetImage, Attachment } from './asset-block';
import { Callout } from './callout';
import { InternalLink } from './internal-link';
import { EditorTableKit } from './table';
import { BlockCommands, BlockHistoryBoundary } from './block-commands';
import { BlockRangeSelection } from './block-range-selection';

interface EditorExtensionOptions {
  createId?: () => string;
  contentSchemaVersion?: ContentSchemaVersion;
  codeBlock?: AnyExtension;
  callout?: AnyExtension;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
  const createId = options.createId ?? createBlockId;
  const contentSchemaVersion = options.contentSchemaVersion ?? 4;
  const versionedExtensions = contentSchemaVersion >= 2
    ? [options.callout ?? Callout, Highlight.configure({ multicolor: contentSchemaVersion >= 4 })]
    : [];
  const addressableTypes = contentSchemaVersion >= 2
    ? BLOCK_ID_NODE_TYPES.filter(type => contentSchemaVersion >= 3 || !['table', 'tableRow', 'tableCell', 'tableHeader'].includes(type))
    : BLOCK_ID_NODE_TYPES.filter(type => !['callout', 'table', 'tableRow', 'tableCell', 'tableHeader'].includes(type));

  return [
    StarterKit.configure({
      link: false,
      ...(options.codeBlock === undefined ? {} : { codeBlock: false }),
    }),
    Placeholder.configure({
      placeholder: '输入 /打开命令菜单…',
      showOnlyCurrent: true,
      // Lists, quotes and callouts contain editable paragraphs below the top level.
      includeChildren: true,
    }),
    Link.configure({
      openOnClick: false,
      autolink: true,
      defaultProtocol: 'https',
      isAllowedUri: (href) => normalizeSafeLink(href) !== null,
      shouldAutoLink: (href) => normalizeSafeLink(href) !== null,
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CharacterCount,
    BlockCommands,
    BlockHistoryBoundary,
    BlockRangeSelection,
    InternalLink,
    AssetImage,
    Attachment,
    ...(options.codeBlock === undefined ? [] : [options.codeBlock]),
    ...versionedExtensions,
    ...(contentSchemaVersion >= 4 ? [TextColor] : []),
    ...(contentSchemaVersion >= 3 ? [EditorTableKit] : []),
    UniqueID.configure({
      attributeName: 'blockId',
      types: [...addressableTypes],
      generateID: () => createId(),
    }),
  ];
}
