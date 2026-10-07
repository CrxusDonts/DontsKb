import type { WorkspaceId } from '@dontskb/shared';

import type { Asset } from './asset';

export interface AssetRepository {
  findById(workspaceId: WorkspaceId, id: string): Promise<Asset | null>;
}
