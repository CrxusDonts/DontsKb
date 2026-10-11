import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';
import { createEditorExtensions } from '../../src/tiptap/create-editor-extensions';
import { SUPPORTED_CONTENT_SCHEMA_VERSIONS } from '../../src/content-schema-version';
import { migrateEditorDocument, parseVersionedDocument } from '../../src/content-version';
import { extractInternalDocumentLinks, extractSearchBlocks } from '../../src/projections';
import { extractAssetReferences } from '../../src/asset-references';
import { Diagram } from '../../src/tiptap/diagram';
import v1 from '../fixtures/content-v1/representative.json';
import v2 from '../fixtures/content-v2/callout-highlight.json';

const paragraph = { type: 'paragraph', attrs: { blockId: 'text' }, content: [{ type: 'text', text: '历史正文' }] };
const fixtures = [
  v1,
  v2,
  {
    type: 'doc',
    content: [
      {
        type: 'table',
        attrs: { blockId: 'table' },
        content: [
          {
            type: 'tableRow',
            attrs: { blockId: 'row' },
            content: [{ type: 'tableCell', attrs: { blockId: 'cell' }, content: [paragraph] }],
          },
        ],
      },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        ...paragraph,
        content: [{ type: 'text', text: '历史正文', marks: [{ type: 'highlight', attrs: { color: '#e8e6e1' } }] }],
      },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        type: 'details',
        attrs: { blockId: 'details' },
        content: [
          {
            type: 'detailsSummary',
            attrs: { blockId: 'summary', textAlign: 'center' },
            content: [{ type: 'text', text: '折叠标题' }],
          },
          { type: 'detailsContent', attrs: { blockId: 'body' }, content: [paragraph] },
        ],
      },
    ],
  },
  {
    type: 'doc',
    content: [
      { type: 'diagram', attrs: { blockId: 'diagram', title: '历史图表', sourceAssetId: null, previewAssetId: null } },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        type: 'diagram',
        attrs: {
          blockId: 'diagram',
          title: '缩放图表',
          sourceAssetId: null,
          previewAssetId: null,
          widthPercent: 50,
          alignment: 'center',
        },
      },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        type: 'htmlEmbed',
        attrs: {
          blockId: 'html',
          assetId: '00000000-0000-4000-8000-000000000080',
          filename: 'report.html',
          mimeType: 'text/html',
          size: 128,
          title: '历史报告',
          caption: null,
          height: 420,
          externalResources: true,
        },
      },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        attrs: { blockId: 'resizable-mermaid', language: 'mermaid', widthPercent: 60, alignment: 'center' },
        content: [{ type: 'text', text: 'flowchart LR\nA-->B' }],
      },
    ],
  },
  {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        attrs: { blockId: 'sized-mermaid', language: 'mermaid', blockHeight: 640 },
        content: [{ type: 'text', text: 'flowchart LR\nA-->B' }],
      },
    ],
  },
];

function schemaContract(schema: ReturnType<typeof getSchema>) {
  return {
    nodes: Object.fromEntries(
      Object.entries(schema.nodes).map(([name, node]) => [
        name,
        {
          attrs: node.spec.attrs,
          content: node.spec.content,
          marks: node.spec.marks,
          group: node.spec.group,
          inline: node.spec.inline,
          atom: node.spec.atom,
          isolating: node.spec.isolating,
        },
      ]),
    ),
    marks: Object.fromEntries(
      Object.entries(schema.marks).map(([name, mark]) => [
        name,
        { attrs: mark.spec.attrs, excludes: mark.spec.excludes },
      ]),
    ),
  };
}

function changedEntries<T>(previous: Record<string, T>, current: Record<string, T>) {
  return Object.fromEntries(
    [...new Set([...Object.keys(previous), ...Object.keys(current)])]
      .filter(name => JSON.stringify(previous[name]) !== JSON.stringify(current[name]))
      .map(name => [name, current[name] ?? null]),
  );
}

describe.each(SUPPORTED_CONTENT_SCHEMA_VERSIONS)('content schema version %s', version => {
  it('retains the browser schema contract without loading editor-only extensions', () => {
    const content = getSchema(createContentExtensions({ contentSchemaVersion: version }));
    const browser = getSchema(createEditorExtensions({ contentSchemaVersion: version }));
    const contract = schemaContract(content);
    // The v1 baseline plus each adjacent delta pins every supported schema without
    // repeating unchanged nodes six times. Removed entries remain explicit.
    const previousVersion = SUPPORTED_CONTENT_SCHEMA_VERSIONS[version - 2];
    if (previousVersion === undefined) {
      expect(contract).toMatchSnapshot();
    } else {
      const previous = schemaContract(getSchema(createContentExtensions({ contentSchemaVersion: previousVersion })));
      expect({
        nodes: changedEntries(previous.nodes, contract.nodes),
        marks: changedEntries(previous.marks, contract.marks),
      }).toMatchSnapshot();
    }
    expect(Object.keys(content.nodes)).toEqual(Object.keys(browser.nodes));
    expect(Object.keys(content.marks)).toEqual(Object.keys(browser.marks));
    for (const [name, node] of Object.entries(content.nodes)) {
      expect(node.spec.attrs).toEqual(browser.nodes[name]!.spec.attrs);
      expect(node.spec.content).toEqual(browser.nodes[name]!.spec.content);
    }
    for (const [name, mark] of Object.entries(content.marks)) {
      expect(mark.spec.attrs).toEqual(browser.marks[name]!.spec.attrs);
    }
    expect(content.nodes.paragraph!.spec.attrs).toHaveProperty('blockId');
    expect('textAlign' in content.nodes.paragraph!.spec.attrs!).toBe(version >= 5);
    for (const name of ['placeholder', 'findAndReplace', 'uniqueID', 'blockCommands']) {
      expect(createContentExtensions().map(extension => extension.name)).not.toContain(name);
    }
  });

  it('reads and migrates historical JSON without changing projections or identities', () => {
    const fixture = fixtures[version - 1]!;
    const parsed = parseVersionedDocument(fixture, version);
    expect(parsed).toEqual(fixture);
    const project = (document: typeof parsed) => ({
      search: extractSearchBlocks(document),
      links: extractInternalDocumentLinks(document),
      assets: extractAssetReferences(document),
    });
    const projections = project(parsed);
    expect(projections).toMatchSnapshot();
    expect(project(migrateEditorDocument(fixture, version).content)).toEqual(projections);
    const invalid = structuredClone(fixture);
    Object.assign(invalid.content[0]!.attrs, { unsupportedAttribute: true });
    expect(() => parseVersionedDocument(invalid, version)).toThrow(/unknown attribute/);
    if (version > 1) expect(() => parseVersionedDocument(fixture, version - 1)).toThrow();
  });
});

it('preserves configured node options and NodeViews in the browser factory', () => {
  const nodeView = () => ({ dom: {} as HTMLElement });
  const custom = Diagram.extend({ addNodeView: () => nodeView });
  expect(createEditorExtensions({ diagram: custom }).find(extension => extension.name === 'diagram')).toBe(custom);
});

it('keeps diagram presentation out of version six and validates version seven bounds', () => {
  const diagram = fixtures[6]!;
  expect(() => parseVersionedDocument(diagram, 6)).toThrow();
  expect(parseVersionedDocument(diagram, 7)).toEqual(diagram);
  const invalid = {
    type: 'doc',
    content: [
      {
        type: 'diagram',
        attrs: { blockId: 'diagram', title: '图表', sourceAssetId: null, previewAssetId: null, widthPercent: 101 },
      },
    ],
  };
  expect(() => parseVersionedDocument(invalid, 7)).toThrow();
});
