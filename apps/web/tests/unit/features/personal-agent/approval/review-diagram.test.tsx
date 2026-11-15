import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewPanel } from '../../../../../src/features/personal-agent/approval/review-panel';

vi.mock('../../../../../src/features/assets/asset-access', () => ({ assetAccess: { probe: async () => {} } }));
vi.mock('../../../../../src/features/personal-agent/proposals/native-proposal-content', () => ({
  parseNativeProposal: (content: { editor: unknown }) => ({ status: 'valid', document: content.editor }),
  NativeProposalContent: () => <div>正文</div>,
}));
vi.mock('../../../../../src/features/personal-agent/proposals/artifact-reports', () => ({
  ArtifactReports: ({ bodyAssetIds }: { bodyAssetIds: string[] }) => <output>{JSON.stringify(bodyAssetIds)}</output>,
}));
it('does not treat an asset identifier mentioned in prose as an embedded diagram', () => {
  const proposal = {
    id: 'p',
    taskId: 't',
    kind: 'document_create',
    targetId: 'new',
    baseRevision: 0,
    goalRevision: 1,
    summary: '图',
    digest: 'a'.repeat(64),
    status: 'pending',
    expiresAt: '2099-01-01T00:00:00Z',
  } as const;
  const detail = {
    proposal,
    beforeTitle: '',
    beforeMarkdown: '',
    beforeContent: null,
    afterTitle: '文章',
    afterMarkdown: '',
    afterContent: {
      schemaVersion: 4,
      editor: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '预览 asset-one 尚未嵌入' }] }],
      },
    },
    warnings: [],
    changedBlockIds: [],
    artifacts: [{ artifactId: 'a', kind: 'drawio', pages: [{ assetId: 'asset-one' }] }],
  };
  render(
    <ReviewPanel
      proposal={proposal}
      detail={detail as never}
      status="pending"
      busy={false}
      onConfirm={() => {}}
      onReject={() => {}}
      onVerify={() => {}}
      onClose={() => {}}
      error={null}
      onReload={() => {}}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('[]');
});
it('recognizes only a diagram node preview asset as already displayed', () => {
  const proposal = {
    id: 'p',
    taskId: 't',
    kind: 'document_create',
    targetId: 'new',
    baseRevision: 0,
    goalRevision: 1,
    summary: '图',
    digest: 'a'.repeat(64),
    status: 'pending',
    expiresAt: '2099-01-01T00:00:00Z',
  } as const;
  const preview = '22222222-2222-4222-8222-222222222222';
  const detail = {
    proposal,
    beforeTitle: '',
    beforeMarkdown: '',
    beforeContent: null,
    afterTitle: '文章',
    afterMarkdown: '',
    afterContent: {
      schemaVersion: 4,
      editor: {
        type: 'doc',
        content: [
          {
            type: 'diagram',
            attrs: {
              blockId: 'diagram',
              title: '图',
              sourceAssetId: '11111111-1111-4111-8111-111111111111',
              previewAssetId: preview,
            },
          },
        ],
      },
    },
    warnings: [],
    changedBlockIds: [],
    artifacts: [{ artifactId: 'a', kind: 'drawio', pages: [{ assetId: preview }] }],
  };
  render(
    <ReviewPanel
      proposal={proposal}
      detail={detail as never}
      status="pending"
      busy={false}
      onConfirm={() => {}}
      onReject={() => {}}
      onVerify={() => {}}
      onClose={() => {}}
      error={null}
      onReload={() => {}}
    />,
  );
  expect(screen.getByText(JSON.stringify([preview]))).toBeInTheDocument();
});
