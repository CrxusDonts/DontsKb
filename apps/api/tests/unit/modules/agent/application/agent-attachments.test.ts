import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it, vi } from 'vitest';
import { AgentAttachments } from '../../../../../src/modules/agent/application/agent-attachments';
import type { AssetService } from '../../../../../src/modules/assets/application/asset-service';
const actor = { workspaceId: randomUUID(), userId: randomUUID() } as ActorContext;
function fixture(mimeType: string, filename: string, text: string) {
  const bytes = Buffer.from(text);
  const asset = {
    id: randomUUID(),
    filename,
    mimeType,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const download = vi.fn(async () => ({ asset, bytes }));
  const attachments = new AgentAttachments({ get: async () => asset, download } as unknown as AssetService);
  return { attachments, asset, download };
}
describe('frozen Agent attachments', () => {
  it('freezes verified UTF-8 text but identifies unsupported binary references honestly', async () => {
    const text = fixture('text/markdown', 'note.md', '中文资料');
    const context = await text.attachments.freeze(actor, text.asset.id);
    expect(context).toMatchObject({ parseStatus: 'text', text: '中文资料', sha256: text.asset.sha256 });
    const pdf = fixture('application/pdf', 'note.pdf', '%PDF');
    expect(await pdf.attachments.freeze(actor, pdf.asset.id)).toMatchObject({ parseStatus: 'reference' });
    expect(pdf.download).not.toHaveBeenCalled();
  });
  it('keeps only image identity in the context and hydrates authorized image checkpoints', async () => {
    const f = fixture('image/png', 'a.png', 'image-bytes');
    const context = await f.attachments.freeze(actor, f.asset.id);
    expect(context).toMatchObject({ parseStatus: 'image' });
    expect(context.text).toBeUndefined();
    const result = await f.attachments.hydrateHistory(actor, [
      { role: 'user', content: [{ type: 'image', data: `agent-asset:${f.asset.id}`, mimeType: 'image/png' }] },
    ]);
    expect(result.images[0]?.assetId).toBe(f.asset.id);
    expect(JSON.stringify(result.messages)).toContain(Buffer.from('image-bytes').toString('base64'));
  });
  it('refuses bytes changed after metadata was frozen', async () => {
    const f = fixture('image/png', 'a.png', 'original');
    const context = await f.attachments.freeze(actor, f.asset.id);
    f.download.mockResolvedValue({ asset: f.asset, bytes: Buffer.from('tampered') });
    await expect(f.attachments.image(actor, context)).rejects.toThrow('immutable metadata');
  });
});
