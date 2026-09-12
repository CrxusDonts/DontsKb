import type { ActorContext, DocumentId } from '@dontskb/shared';
import type { NavigationRepository } from '../domain/navigation-repository';
import { DocumentNotFoundError } from './knowledge-errors';

export class NavigationService {
  constructor(private readonly navigation: NavigationRepository) {}
  list(actor: ActorContext) {
    return this.navigation.list(actor);
  }
  async favorite(actor: ActorContext, id: DocumentId, favorite: boolean) {
    if (!(await this.navigation.update(actor, id, { favorite }))) throw new DocumentNotFoundError(id);
  }
  async visit(actor: ActorContext, id: DocumentId) {
    if (!(await this.navigation.update(actor, id, { visited: true }))) throw new DocumentNotFoundError(id);
  }
}
