import type { BackendComponents } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { parseNativeProposal } from '../../../../../src/features/personal-agent/proposals/native-proposal-content';

vi.mock('../../../../../src/features/editor/document-editor', () => ({ DocumentEditor: () => null }));

it('requires the existing complete HTML attributes while accepting every generated artifact type', () => {
  const content: NonNullable<BackendComponents['schemas']['AgentProposalDetail']['afterContent']> = {
    schemaVersion: 4,
    editor: {
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { blockId: 'mermaid', language: 'mermaid' },
          content: [{ type: 'text', text: 'graph TD; A-->B' }],
        },
        {
          type: 'diagram',
          attrs: {
            blockId: 'drawio',
            title: '整图',
            sourceAssetId: '11111111-1111-4111-8111-111111111111',
            previewAssetId: '22222222-2222-4222-8222-222222222222',
          },
        },
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: 'html',
            assetId: '33333333-3333-4333-8333-333333333333',
            filename: '作品.html',
            mimeType: 'text/html',
            size: 56,
            title: '作品',
            caption: null,
            height: 480,
            externalResources: false,
          },
        },
      ],
    },
  };
  expect(parseNativeProposal(content).status).toBe('valid');
  const incomplete = structuredClone(content);
  if (incomplete.editor.content?.[2]?.attrs)
    delete (incomplete.editor.content[2].attrs as Record<string, unknown>).caption;
  expect(parseNativeProposal(incomplete).status).toBe('valid');
  if (incomplete.editor.content?.[2]?.attrs)
    delete (incomplete.editor.content[2].attrs as Record<string, unknown>).assetId;
  expect(parseNativeProposal(incomplete).status).toBe('invalid');
});
