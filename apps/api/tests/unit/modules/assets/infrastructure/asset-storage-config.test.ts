import { describe, expect, it } from 'vitest';
import { parseAssetStorageConfig } from '../../../../../src/modules/assets/infrastructure/asset-storage-config';

const env = {
  ASSET_STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'https://s3.example.test',
  S3_REGION: 'auto',
  S3_BUCKET: 'private',
  S3_ACCESS_KEY_ID: 'test',
  S3_SECRET_ACCESS_KEY: 'test',
};
describe('asset storage configuration', () => {
  it('defaults to local but refuses unknown drivers and incomplete S3 configuration', () => {
    expect(parseAssetStorageConfig({}).driver).toBe('local');
    expect(() => parseAssetStorageConfig({ ASSET_STORAGE_DRIVER: 'typo' })).toThrow();
    for (const field of ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) {
      expect(() => parseAssetStorageConfig({ ...env, [field]: '' })).toThrow();
    }
  });
  it('accepts HTTPS and permits HTTP only on explicit test or development loopback', () => {
    expect(parseAssetStorageConfig(env).driver).toBe('s3');
    for (const endpoint of [
      'http://s3.example.test',
      'https://user:secret@s3.example.test',
      'https://s3.example.test?query=1',
      'https://s3.example.test/path',
    ]) {
      expect(() => parseAssetStorageConfig({ ...env, S3_ENDPOINT: endpoint, NODE_ENV: 'test' })).toThrow();
    }
    expect(() => parseAssetStorageConfig({ ...env, S3_ENDPOINT: 'http://127.0.0.1:59010' })).toThrow();
    expect(parseAssetStorageConfig({ ...env, S3_ENDPOINT: 'http://127.0.0.1:59010', NODE_ENV: 'test' }).driver).toBe(
      's3',
    );
  });
  it('bounds TTLs, parses booleans strictly and rejects unsafe prefixes', () => {
    for (const value of ['59', '3601', 'NaN', '1.2'])
      expect(() => parseAssetStorageConfig({ ...env, ASSET_UPLOAD_URL_TTL_SECONDS: value })).toThrow();
    for (const value of ['59', '86401', 'NaN', '1.2'])
      expect(() => parseAssetStorageConfig({ ...env, ASSET_READ_URL_TTL_SECONDS: value })).toThrow();
    expect(parseAssetStorageConfig({ ...env, ASSET_READ_URL_TTL_SECONDS: '86400' }).readTtlSeconds).toBe(86400);
    expect(() => parseAssetStorageConfig({ ...env, S3_FORCE_PATH_STYLE: 'yes' })).toThrow();
    expect(() => parseAssetStorageConfig({ ...env, S3_PREFIX: '../other' })).toThrow();
    expect(parseAssetStorageConfig({ ...env, S3_PREFIX: 'test/assets/' })).toMatchObject({
      prefix: 'test/assets',
      uploadTtlSeconds: 600,
      readTtlSeconds: 86400,
    });
  });
});
