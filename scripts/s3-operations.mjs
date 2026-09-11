// Archive-only S3 adapter. API upload lifecycle remains in the assets module.
// Restore uses RESTORE_S3_* exclusively so source configuration cannot select a target.
import { isAssetStorageKey } from './asset-storage-key.mjs';
export function parseArchiveStorageConfig(environment, { restore = false } = {}) {
  const prefix = restore ? 'RESTORE_' : '';
  const driver = environment[`${prefix}ASSET_STORAGE_DRIVER`] ?? 'local';
  if (driver === 'local') return null;
  if (driver !== 's3') throw new Error(`${prefix}ASSET_STORAGE_DRIVER must be local or s3.`);
  const required = name => {
    const value = environment[`${prefix}${name}`]?.trim();
    if (!value) throw new Error(`${prefix}${name} is required for S3 archive operations.`);
    return value;
  };
  let endpoint;
  try {
    endpoint = new URL(required('S3_ENDPOINT'));
  } catch {
    throw new Error('Invalid S3 archive endpoint.');
  }
  const allowHttp =
    ['test', 'development'].includes(environment.NODE_ENV) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (
    (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && allowHttp)) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.pathname !== '/'
  ) {
    throw new Error('S3 archive endpoint must be an HTTPS origin; HTTP loopback is test/development only.');
  }
  const objectPrefix = (environment[`${prefix}S3_PREFIX`] ?? '').replace(/\/$/, '');
  if (objectPrefix && !objectPrefix.split('/').every(part => /^[a-zA-Z0-9_-]+(?:[.][a-zA-Z0-9_-]+)*$/.test(part))) {
    throw new Error('S3 archive prefix must contain safe relative path segments.');
  }
  const forcePathStyle = environment[`${prefix}S3_FORCE_PATH_STYLE`] ?? 'false';
  if (!['true', 'false'].includes(forcePathStyle)) throw new Error('S3 archive path style must be true or false.');
  return {
    endpoint: endpoint.origin,
    region: required('S3_REGION'),
    bucket: required('S3_BUCKET'),
    accessKeyId: required('S3_ACCESS_KEY_ID'),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    prefix: objectPrefix,
    forcePathStyle: forcePathStyle === 'true',
  };
}

export async function openArchiveStorage(environment, options) {
  const config = parseArchiveStorageConfig(environment, options);
  if (!config) return undefined;
  const { S3Client, GetObjectCommand, PutObjectCommand, ListObjectsV2Command } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
  });
  const safe = async operation => {
    try {
      return await operation();
    } catch {
      throw new Error(
        'S3 archive operation failed; check connectivity, permissions, object integrity and conditional-create support using signature-safe diagnostics.',
      );
    }
  };
  const object = key => {
    if (!isAssetStorageKey(key)) throw new Error('Invalid S3 archive asset key.');
    return { Bucket: config.bucket, Key: config.prefix ? `${config.prefix}/${key}` : key };
  };
  const send = command => client.send(command, { abortSignal: AbortSignal.timeout(30_000) });
  return {
    driver: 's3',
    close() {
      client.destroy();
    },
    async assertEmpty() {
      const result = await safe(() =>
        send(
          new ListObjectsV2Command({
            Bucket: config.bucket,
            Prefix: config.prefix ? `${config.prefix}/` : '',
            MaxKeys: 1,
          }),
        ),
      );
      if ((result.Contents?.length ?? 0) || result.IsTruncated)
        throw new Error('The restore S3 prefix must be empty; existing objects will not be overwritten.');
    },
    async read(key) {
      const input = object(key);
      return safe(async () => {
        const result = await send(new GetObjectCommand(input));
        const body = result.Body;
        if (!body) throw new Error('Missing object body.');
        try {
          if ((result.ContentLength ?? 0) > 20971520) throw new Error('Asset exceeds size limit.');
          const chunks = [];
          let size = 0;
          for await (const chunk of body) {
            size += chunk.byteLength;
            if (size > 20971520) throw new Error('Asset exceeds size limit.');
            chunks.push(chunk);
          }
          return Buffer.concat(chunks, size);
        } finally {
          body.destroy?.();
        }
      });
    },
    async put(key, bytes, mimeType = 'application/octet-stream') {
      const input = object(key);
      if (bytes.byteLength > 20971520) throw new Error('Asset exceeds size limit.');
      await safe(() => send(new PutObjectCommand({ ...input, Body: bytes, ContentType: mimeType, IfNoneMatch: '*' })));
    },
  };
}
