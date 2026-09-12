import { createHash } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { AssetService } from '../../assets/application/asset-service';
import type { AgentContext } from '../domain/agent-state';
import { InvalidAgentRequestError } from './agent-errors';
export type AgentImage = { assetId: string; data: string; mimeType: string };
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export class AgentAttachments {
  constructor(private readonly assets: AssetService) {}
  async freeze(actor: ActorContext, assetId: string): Promise<AgentContext> {
    const asset = await this.assets.get(actor, assetId);
    const context: AgentContext = {
      kind: 'asset',
      assetId,
      title: asset.filename,
      mimeType: asset.mimeType,
      size: asset.size,
      sha256: asset.sha256,
      parseStatus: 'reference',
    };
    if (imageTypes.has(asset.mimeType)) {
      if (asset.size > 5_000_000) throw new InvalidAgentRequestError('Agent images must be at most 5 MB');
      context.parseStatus = 'image';
    } else if (
      ['text/plain', 'text/markdown'].includes(asset.mimeType) ||
      /\.(txt|md|markdown)$/i.test(asset.filename)
    ) {
      if (asset.size > 100_000)
        throw new InvalidAgentRequestError('Text attachment exceeds 100 KB; attach an excerpt instead');
      const { bytes } = await this.assets.download(actor, assetId);
      this.verify(bytes, context);
      try {
        context.text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        context.parseStatus = 'text';
      } catch {
        throw new InvalidAgentRequestError('Text attachment must contain UTF-8 text');
      }
    }
    return context;
  }
  private verify(bytes: Uint8Array, context: AgentContext) {
    if (bytes.length !== context.size || createHash('sha256').update(bytes).digest('hex') !== context.sha256)
      throw new InvalidAgentRequestError('Attachment bytes do not match its immutable metadata');
  }
  async image(actor: ActorContext, context: AgentContext): Promise<AgentImage> {
    const { asset, bytes } = await this.assets.download(actor, context.assetId!);
    if (!imageTypes.has(asset.mimeType) || asset.size > 5_000_000)
      throw new InvalidAgentRequestError('Unsupported image');
    this.verify(bytes, context);
    return { assetId: asset.id, mimeType: asset.mimeType, data: Buffer.from(bytes).toString('base64') };
  }
  async hydrateHistory(
    actor: ActorContext,
    history: unknown[],
  ): Promise<{ messages: unknown[]; images: AgentImage[] }> {
    const messages = structuredClone(history) as { content?: unknown }[];
    let total = 0;
    const images: AgentImage[] = [];
    for (const message of messages)
      if (Array.isArray(message.content))
        for (const part of message.content as { type?: string; data?: string; mimeType?: string }[]) {
          if (part.type === 'image' && part.data?.startsWith('agent-asset:')) {
            const context = await this.freeze(actor, part.data.slice('agent-asset:'.length));
            const image = await this.image(actor, context);
            total += image.data.length;
            if (total > 14_000_000)
              throw new InvalidAgentRequestError('Historical images exceed context budget; start a new conversation');
            images.push(image);
            part.data = image.data;
            part.mimeType = image.mimeType;
          }
        }
    return { messages, images };
  }
}
