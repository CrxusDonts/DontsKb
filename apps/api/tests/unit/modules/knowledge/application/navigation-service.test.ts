import { describe, expect, it, vi } from 'vitest';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { NavigationService } from '../../../../../src/modules/knowledge/application/navigation-service';
import { DocumentNotFoundError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
const actor = { userId: 'user', workspaceId: 'workspace' } as ActorContext;
const id = 'document' as DocumentId;
describe('NavigationService', () => {
  it('scopes navigation and mutations to the actor without writing content', async () => {
    const repository = {
      list: vi.fn().mockResolvedValue({ favorites: [], recent: [] }),
      update: vi.fn().mockResolvedValue(true),
    };
    const service = new NavigationService(repository);
    await service.list(actor);
    await service.favorite(actor, id, true);
    await service.visit(actor, id);
    expect(repository.list).toHaveBeenCalledWith(actor);
    expect(repository.update).toHaveBeenCalledWith(actor, id, { favorite: true });
    expect(repository.update).toHaveBeenCalledWith(actor, id, { visited: true });
  });
  it('rejects missing, deleted or foreign documents', async () => {
    const service = new NavigationService({ list: vi.fn(), update: vi.fn().mockResolvedValue(false) });
    await expect(service.favorite(actor, id, true)).rejects.toBeInstanceOf(DocumentNotFoundError);
    await expect(service.visit(actor, id)).rejects.toBeInstanceOf(DocumentNotFoundError);
  });
});
