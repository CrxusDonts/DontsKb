import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReviewPanel } from '../../../../../src/features/personal-agent/approval/review-panel';

const assets = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../../../../../src/features/assets/asset-access', () => ({ assetAccess: { probe: assets.load } }));
vi.mock('../../../../../src/features/personal-agent/proposals/native-proposal-content', () => ({
  parseNativeProposal: () => ({ status: 'valid', document: {} }),
  NativeProposalContent: () => <div>正文</div>,
}));
it('blocks confirmation when a private attachment cannot be read', async () => {
  assets.load.mockRejectedValue(new Error('offline'));
  const proposal = {
    id: 'p',
    taskId: 't',
    kind: 'document_create',
    targetId: 'new',
    baseRevision: 0,
    goalRevision: 1,
    summary: '附件',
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
      editor: { type: 'doc', content: [{ type: 'assetImage', attrs: { assetId: 'private-asset' } }] },
    },
    warnings: [],
    changedBlockIds: [],
    artifacts: [],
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
  await waitFor(() => expect(assets.load).toHaveBeenCalledWith('private-asset', expect.any(AbortSignal)));
  expect(await screen.findByText(/附件无法读取/)).toBeVisible();
  expect(screen.getByRole('button', { name: '确认保存' })).toBeDisabled();
});
