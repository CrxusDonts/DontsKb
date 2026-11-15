import { DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import TextAlign from '@tiptap/extension-text-align';
import { Diagram } from './diagram';
import { HtmlEmbed } from './html-embed';
import { Columns, Column } from './columns';
import { ImagePresentation } from './image-presentation';
import { EditorDetails } from './details';
import { TextColor } from './text-color';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';
import { Extension, type AnyExtension, type Extensions } from '@tiptap/core';

import { requireSupportedContentSchemaVersion, type ContentSchemaVersion } from '../content-schema-version';
import { normalizeSafeLink } from '../safe-link';
import { BLOCK_ID_NODE_TYPES } from './block-id';
import { AssetImage, Attachment } from './asset-block';
import { Callout } from './callout';
import { InternalLink } from './internal-link';
import { EditorTableKit } from './table';

export interface ContentExtensionOptions {
  contentSchemaVersion?: ContentSchemaVersion;
  codeBlock?: AnyExtension;
  callout?: AnyExtension;
  diagram?: AnyExtension;
  htmlEmbed?: AnyExtension;
  columns?: AnyExtension;
}

export function createContentExtensions(options: ContentExtensionOptions = {}): Extensions {
  if (options.contentSchemaVersion !== undefined) requireSupportedContentSchemaVersion(options.contentSchemaVersion);

  return [
    StarterKit.configure({
      link: false,
      undoRedo: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      listKeymap: false,
      ...(options.codeBlock === undefined ? {} : { codeBlock: false }),
    }),
    Link.configure({
      openOnClick: false,
      autolink: true,
      defaultProtocol: 'https',
      isAllowedUri: href => normalizeSafeLink(href) !== null,
      shouldAutoLink: href => normalizeSafeLink(href) !== null,
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TextAlign.configure({
      types: ['paragraph', 'heading', 'detailsSummary'],
      alignments: ['left', 'center', 'right'],
    }),
    EditorDetails,
    DetailsSummary.extend({ content: 'inline*' }),
    DetailsContent,
    options.diagram ?? Diagram,
    options.columns ?? Columns,
    Column,
    ImagePresentation.configure({
      blockHeight: true,
      types: ['assetImage', 'diagram', 'codeBlock', 'htmlEmbed'],
    }),
    options.htmlEmbed ?? HtmlEmbed,
    InternalLink,
    AssetImage,
    Attachment,
    ...(options.codeBlock === undefined ? [] : [options.codeBlock]),
    options.callout ?? Callout,
    Highlight.configure({ multicolor: true }),
    TextColor,
    EditorTableKit,
    // 持久化属性不依赖 UniqueID 扩展在浏览器中的生命周期。
    Extension.create({
      name: 'blockIdAttributes',
      priority: 10000,
      addGlobalAttributes() {
        return [
          {
            types: [...BLOCK_ID_NODE_TYPES],
            attributes: {
              blockId: {
                default: null,
                parseHTML: element => element.getAttribute('data-blockId'),
                renderHTML: attributes => (attributes.blockId ? { 'data-blockId': attributes.blockId } : {}),
              },
            },
          },
        ];
      },
    }),
  ];
}
