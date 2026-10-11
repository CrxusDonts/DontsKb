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

import { CURRENT_CONTENT_SCHEMA_VERSION, type ContentSchemaVersion } from '../content-schema-version';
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
  const contentSchemaVersion = options.contentSchemaVersion ?? CURRENT_CONTENT_SCHEMA_VERSION;
  const versionedExtensions =
    contentSchemaVersion >= 2
      ? [options.callout ?? Callout, Highlight.configure({ multicolor: contentSchemaVersion >= 4 })]
      : [];
  const addressableTypes =
    contentSchemaVersion >= 2
      ? BLOCK_ID_NODE_TYPES.filter(
          type => contentSchemaVersion >= 3 || !['table', 'tableRow', 'tableCell', 'tableHeader'].includes(type),
        )
      : BLOCK_ID_NODE_TYPES.filter(
          type => !['callout', 'table', 'tableRow', 'tableCell', 'tableHeader'].includes(type),
        );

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
    ...(contentSchemaVersion >= 5
      ? [
          TextAlign.configure({
            types: ['paragraph', 'heading', 'detailsSummary'],
            alignments: ['left', 'center', 'right'],
          }),
          EditorDetails,
          DetailsSummary.extend({ content: 'inline*' }),
          DetailsContent,
        ]
      : []),
    ...(contentSchemaVersion >= 6
      ? [
          options.diagram ?? Diagram,
          options.columns ?? Columns,
          Column,
          ImagePresentation.configure({
            blockHeight: contentSchemaVersion >= 10,
            types:
              contentSchemaVersion >= 9
                ? ['assetImage', 'diagram', 'codeBlock', 'htmlEmbed']
                : contentSchemaVersion >= 7
                  ? ['assetImage', 'diagram']
                  : ['assetImage'],
          }),
        ]
      : []),
    ...(contentSchemaVersion >= 8 ? [options.htmlEmbed ?? HtmlEmbed] : []),
    InternalLink,
    AssetImage,
    Attachment,
    ...(options.codeBlock === undefined ? [] : [options.codeBlock]),
    ...versionedExtensions,
    ...(contentSchemaVersion >= 4 ? [TextColor] : []),
    ...(contentSchemaVersion >= 3 ? [EditorTableKit] : []),
    // Keep the persisted attribute contract independent of UniqueID's browser lifecycle.
    Extension.create({
      name: 'blockIdAttributes',
      priority: 10000,
      addGlobalAttributes() {
        return [
          {
            types: addressableTypes
              .filter(type => contentSchemaVersion >= 8 || type !== 'htmlEmbed')
              .filter(type => contentSchemaVersion >= 6 || !['diagram', 'columns', 'column'].includes(type))
              .filter(
                type => contentSchemaVersion >= 5 || !['details', 'detailsContent', 'detailsSummary'].includes(type),
              ),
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
