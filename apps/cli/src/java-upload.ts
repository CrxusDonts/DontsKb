import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type JavaClient, type JavaFile, SdkError } from '@dontskb/sdk/java';
import { readJsonFile, writeJsonAtomic } from './files.js';
import { SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';

interface UploadCheckpoint {
  version: 1;
  origin: string;
  ownerId: string;
  path: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  assetId: string;
}

/** Java-only pending receipts; capabilities and credentials never enter these records. */
export async function uploadJavaAsset(
  client: JavaClient,
  input: JavaFile,
  settings: {
    origin: string;
    path: string;
    directory: string;
    resumeAssetId?: string;
    onCheckpoint: (assetId: string) => void;
  },
) {
  const identity = await client.auth.storedIdentity();
  if (!identity) throw new SdkError('session_required', '请重新登录Java后端。');
  const bytes = input.bytes instanceof Blob ? new Uint8Array(await input.bytes.arrayBuffer()) : input.bytes;
  const fingerprint = {
    origin: settings.origin,
    ownerId: identity.id,
    path: resolve(settings.path),
    fileName: input.filename,
    contentType: input.mimeType,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const key = createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex');
  const file = join(settings.directory, `${key}.json`);
  return withFileLock(file, SESSION_LOCK_OPTIONS, async () => {
    const previous = await readJsonFile<UploadCheckpoint>(file);
    if (
      previous &&
      (previous.version !== 1 ||
        Object.entries(fingerprint).some(([field, value]) => previous[field as keyof typeof fingerprint] !== value) ||
        typeof previous.assetId !== 'string' ||
        !previous.assetId)
    )
      throw new SdkError('invalid_input', '附件上传记录无效或属于其他文件；原记录已保留。');
    const resumeAssetId = settings.resumeAssetId ?? previous?.assetId;
    if (resumeAssetId) settings.onCheckpoint(resumeAssetId);
    const asset = await client.assets.upload(input, {
      ...(resumeAssetId ? { resumeAssetId } : {}),
      onUploadStarted: async assetId => {
        if ((await client.auth.storedIdentity())?.id !== identity.id)
          throw new SdkError('session_required', '登录账号已改变；请切回原账号恢复附件上传。');
        settings.onCheckpoint(assetId);
        await writeJsonAtomic(file, { version: 1, ...fingerprint, assetId } satisfies UploadCheckpoint);
      },
    });
    await rm(file, { force: true });
    return asset;
  });
}
