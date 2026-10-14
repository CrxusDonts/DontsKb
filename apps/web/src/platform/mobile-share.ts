import type { AssetApi } from '../features/assets/asset-api';
import { CaptureAssetRejectedError, type CaptureCreateInput } from '../features/captures/capture-api';

export interface MobileShareCheckpoint {
  assets: Record<string, string>;
  pendingUpload?: { fileId: string; assetId: string };
  body?: CaptureCreateInput;
}
export interface MobileShare {
  id: string;
  text: string;
  title: string;
  receivedAt: number;
  owner: string | null;
  origin: string | null;
  files: { id: string; name: string; mimeType: string; size: number }[];
  submission: MobileShareCheckpoint | null;
}

export async function submitMobileShare(
  share: MobileShare,
  deps: {
    owner: string;
    isCurrent: () => boolean;
    persist: (id: string, owner: string, checkpoint: MobileShareCheckpoint) => Promise<void>;
    readFile: (id: string, fileId: string) => Promise<File>;
    upload: AssetApi['upload'];
    create: (body: CaptureCreateInput) => Promise<{ captureId: string }>;
    complete: (id: string, owner: string) => Promise<void>;
  },
): Promise<string> {
  const current = () => {
    if (!deps.isCurrent()) throw new Error('账号已改变，分享内容已保留，请重新打开。');
  };
  current();
  if (share.owner !== null && share.owner !== deps.owner) throw new Error('分享内容属于其他账号。');
  if ([...share.text].length > 20000 || [...share.title].length > 300) {
    throw new Error('分享内容超过收集箱长度限制，原文已保留。');
  }
  let checkpoint: MobileShareCheckpoint = share.submission ?? { assets: {} };
  const persist = async (next: MobileShareCheckpoint) => {
    current();
    await deps.persist(share.id, deps.owner, next);
    current();
    checkpoint = next;
  };
  await persist(checkpoint);
  if (!checkpoint.body) {
    for (const item of share.files) {
      current();
      if (checkpoint.assets[item.id]) continue;
      const file = await deps.readFile(share.id, item.id);
      current();
      const pending = checkpoint.pendingUpload?.fileId === item.id ? checkpoint.pendingUpload.assetId : undefined;
      const asset = await deps.upload(file, undefined, {
        ...(pending ? { resumeAssetId: pending } : {}),
        onUploadStarted: assetId => persist({ ...checkpoint, pendingUpload: { fileId: item.id, assetId } }),
      });
      current();
      await persist({ assets: { ...checkpoint.assets, [item.id]: asset.id } });
    }
    await persist({
      ...checkpoint,
      body: {
        clientOperationId: share.id,
        rawText: share.text,
        userTitle: share.title,
        note: '',
        assetIds: share.files.map(item => checkpoint.assets[item.id]!),
        source: 'web',
      },
    });
  }
  current();
  let receipt: { captureId: string };
  try {
    receipt = await deps.create(checkpoint.body!);
  } catch (error) {
    // Only a definitive rejection permits a new request body. A missing receipt
    // must retain the exact prior body, including its uploaded assets.
    if (error instanceof CaptureAssetRejectedError) await persist({ assets: {} });
    throw error;
  }
  current();
  // Cleanup failure retains the exact request; retry cannot create a duplicate.
  await deps.complete(share.id, deps.owner);
  return receipt.captureId;
}
