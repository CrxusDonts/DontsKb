import type { WorkspaceId } from '@dontskb/shared';

import type { Asset } from './asset';

export interface AssetRepository {
  save(asset: Asset): Promise<void>;
  findById(workspaceId: WorkspaceId, id: string): Promise<Asset | null>;
}
