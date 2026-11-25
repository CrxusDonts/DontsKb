import { BackendApiError } from '@dontskb/api-client';
import type { ModelProfilesApi } from './model-profiles-api';

async function readSnapshot(api: ModelProfilesApi, signal?: AbortSignal) {
  const [first, providers] = await Promise.all([api.list(undefined, signal), api.listProviders(signal)]);
  if (first.revision !== providers.revision) return null;
  const items = [...first.items];
  const seen = new Set<string>();
  let cursor = first.nextCursor;
  while (cursor) {
    if (seen.has(cursor)) throw new Error('模型目录游标无效。');
    seen.add(cursor);
    const page = await api.list(cursor, signal);
    if (
      page.revision !== first.revision ||
      page.defaultSource !== first.defaultSource ||
      page.defaultProfileId !== first.defaultProfileId
    )
      return null;
    items.push(...page.items);
    cursor = page.nextCursor;
  }
  return { ...first, items, nextCursor: null, providers: providers.items };
}

/** 另一台设备在翻页期间修改目录时，重新读取同一修订下的服务商与模型。 */
export async function readAllModelCatalog(api: ModelProfilesApi, signal?: AbortSignal) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const snapshot = await readSnapshot(api, signal);
      if (snapshot) return snapshot;
    } catch (error) {
      if (!(error instanceof BackendApiError && error.code === 'revision_conflict')) throw error;
    }
  }
  throw new Error('模型目录已变化，请重新读取。');
}
