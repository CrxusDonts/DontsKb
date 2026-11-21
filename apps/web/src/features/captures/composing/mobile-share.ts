import type { AssetApi } from '../../assets/asset-api';
import { CaptureAssetRejectedError, type CaptureCreateRequest } from '../capture-api';

export interface MobileShareCheckpoint {
  assets: Record<string, string>;
  pendingUpload?: { fileId: string; assetId: string };
  body?: CaptureCreateRequest;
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
    create: (body: CaptureCreateRequest) => Promise<{ id: string }>;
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
    const trimmedTitle = share.title.trim();
    const assetIds = share.files.map(item => checkpoint.assets[item.id]!);
    await persist({
      ...checkpoint,
      body: {
        clientOperationId: share.id,
        rawText: share.text,
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
        ...(assetIds.length ? { assetIds } : {}),
      },
    });
  }
  current();
  let receipt: { id: string };
  try {
    receipt = await deps.create(checkpoint.body!);
  } catch (error) {
    // 只有服务器明确拒绝时才能换请求内容。没有收到回执时，保留原请求和已上传附件。
    if (error instanceof CaptureAssetRejectedError) await persist({ assets: {} });
    throw error;
  }
  current();
  // 清理失败时保留原请求，重试才不会重复创建。
  await deps.complete(share.id, deps.owner);
  return receipt.id;
}
