import CharacterCount from '@tiptap/extension-character-count';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import UniqueID from '@tiptap/extension-unique-id';
import StarterKit from '@tiptap/starter-kit';
import type { Extensions } from '@tiptap/core';

import { BLOCK_ID_NODE_TYPES, createBlockId } from './block-id';
import { AssetImage, Attachment } from './asset-block';
import { InternalLink } from './internal-link';

interface EditorExtensionOptions {
  createId?: () => string;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
  const createId = options.createId ?? createBlockId;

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
    UniqueID.configure({
      attributeName: 'blockId',
      types: [...BLOCK_ID_NODE_TYPES],
      generateID: () => createId(),
    }),
  ];
}
