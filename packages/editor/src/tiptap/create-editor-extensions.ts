import CharacterCount from '@tiptap/extension-character-count';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import UniqueID from '@tiptap/extension-unique-id';
import StarterKit from '@tiptap/starter-kit';
import type { Extensions } from '@tiptap/core';

import type { ContentSchemaVersion } from '../content-version';
import { BLOCK_ID_NODE_TYPES, createBlockId } from './block-id';
import { AssetImage, Attachment } from './asset-block';
import { Callout } from './callout';
import { InternalLink } from './internal-link';

interface EditorExtensionOptions {
  createId?: () => string;
  contentSchemaVersion?: ContentSchemaVersion;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
  const createId = options.createId ?? createBlockId;
  const contentSchemaVersion = options.contentSchemaVersion ?? 2;
  const versionedExtensions = contentSchemaVersion === 2
    ? [Callout, Highlight.configure({ multicolor: false })]
    : [];
  const addressableTypes = contentSchemaVersion === 2
    ? BLOCK_ID_NODE_TYPES
    : BLOCK_ID_NODE_TYPES.filter((type) => type !== 'callout');

  return [
    StarterKit.configure({ link: false }),
    Placeholder.configure({
      placeholder: '输入 /打开命令菜单…',
      showOnlyCurrent: true,
      includeChildren: false,
    }),
    Link.configure({
      openOnClick: false,
      autolink: true,
      defaultProtocol: 'https',
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CharacterCount,
    InternalLink,
    AssetImage,
    Attachment,
    ...versionedExtensions,
    UniqueID.configure({
      attributeName: 'blockId',
      types: [...addressableTypes],
      generateID: () => createId(),
    }),
  ];
}
