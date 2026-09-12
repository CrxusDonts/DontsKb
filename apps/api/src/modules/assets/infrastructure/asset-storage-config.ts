type CommonConfig = { uploadTtlSeconds: number; readTtlSeconds: number };
export type S3AssetStorageConfig = CommonConfig & {
  driver: 's3';
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  forcePathStyle: boolean;
};
export type AssetStorageConfig = S3AssetStorageConfig | (CommonConfig & { driver: 'local'; path: string });

export function parseAssetStorageConfig(env: Record<string, string | undefined>): AssetStorageConfig {
  const required = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is required for S3 asset storage.`);
    return value;
  };
  const ttl = (name: string, fallback: number, maximum: number) => {
    const value = env[name] === undefined ? fallback : Number(env[name]);
    if (!Number.isInteger(value) || value < 60 || value > maximum)
      throw new Error(`${name} must be an integer between 60 and ${maximum}.`);
    return value;
  };
  const common = {
    uploadTtlSeconds: ttl('ASSET_UPLOAD_URL_TTL_SECONDS', 600, 3600),
    readTtlSeconds: ttl('ASSET_READ_URL_TTL_SECONDS', 86400, 86400),
  };
  const driver = env.ASSET_STORAGE_DRIVER ?? 'local';
  if (driver === 'local') return { ...common, driver, path: env.ASSET_STORAGE_PATH ?? './data/assets' };
  if (driver !== 's3') throw new Error('ASSET_STORAGE_DRIVER must be local or s3.');
  let endpoint: URL;
  try {
    endpoint = new URL(required('S3_ENDPOINT'));
  } catch {
    throw new Error('S3_ENDPOINT must be a valid S3 endpoint.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  const allowHttp = ['test', 'development'].includes(env.NODE_ENV ?? '') && loopback;
  if (
    (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && allowHttp)) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.pathname !== '/'
  ) {
    throw new Error('S3_ENDPOINT must be an HTTPS origin (HTTP loopback is allowed only in test/development).');
  }
  const prefix = (env.S3_PREFIX ?? '').replace(/\/$/, '');
  if (prefix && !prefix.split('/').every(part => /^[a-zA-Z0-9_-]+(?:[.][a-zA-Z0-9_-]+)*$/.test(part)))
    throw new Error('S3_PREFIX must contain safe relative path segments.');
  const forcePathStyle = env.S3_FORCE_PATH_STYLE ?? 'false';
  if (!['true', 'false'].includes(forcePathStyle)) throw new Error('S3_FORCE_PATH_STYLE must be true or false.');
  return {
    ...common,
    driver,
    endpoint: endpoint.origin,
    region: required('S3_REGION'),
    bucket: required('S3_BUCKET'),
    accessKeyId: required('S3_ACCESS_KEY_ID'),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    prefix,
    forcePathStyle: forcePathStyle === 'true',
  };
}
