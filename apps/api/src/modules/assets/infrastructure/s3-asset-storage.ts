import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  AssetTooLargeError,
  assetObjectMimeType,
  InvalidAssetContentError,
  MAX_ASSET_SIZE_BYTES,
} from '../domain/asset';
import type { AssetStorage, DirectAssetStorage } from '../domain/asset-storage';
import { isAssetStorageKey } from '../domain/asset-storage-key';
import { AssetStorageError } from '../domain/asset-upload';
import type { S3AssetStorageConfig } from './asset-storage-config';

export class S3AssetStorage implements AssetStorage, DirectAssetStorage {
  readonly direct = this;
  readonly htmlExcludedOrigins: readonly string[];
  private readonly client: S3Client;

  constructor(private readonly config: S3AssetStorageConfig) {
    const endpoint = new URL(config.endpoint);
    const origins = [endpoint.origin];
    if (!config.forcePathStyle && !endpoint.hostname.startsWith('[')) {
      const bucketEndpoint = new URL(endpoint);
      bucketEndpoint.hostname = `${config.bucket}.${endpoint.hostname}`;
      origins.push(bucketEndpoint.origin);
    }
    this.htmlExcludedOrigins = [...new Set(origins)];
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Browser grants have no Body when signed: do not bind a checksum for an empty upload.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 2,
    });
  }

  close(): void {
    this.client.destroy();
  }
  onModuleDestroy(): void {
    this.close();
  }

  private object(key: string) {
    if (!isAssetStorageKey(key)) throw new InvalidAssetContentError('Invalid asset storage key.');
    return { Bucket: this.config.bucket, Key: this.config.prefix ? `${this.config.prefix}/${key}` : key };
  }

  private async safe<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AssetTooLargeError || error instanceof InvalidAssetContentError) throw error;
      // SDK errors can contain request URLs and credentials; never propagate them to Nest or callers.
      throw new AssetStorageError();
    }
  }

  async signUpload(key: string, mimeType: string, expiresAt: Date, now: Date) {
    return this.safe(async () => ({
      url: await getSignedUrl(
        this.client,
        new PutObjectCommand({
          ...this.object(key),
          ContentType: assetObjectMimeType(mimeType),
          ...(mimeType === 'text/html' ? { ContentDisposition: 'attachment' } : {}),
          IfNoneMatch: '*',
        }),
        {
          expiresIn: Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
          signingDate: now,
          signableHeaders: new Set([
            'content-type',
            'if-none-match',
            ...(mimeType === 'text/html' ? ['content-disposition'] : []),
          ]),
        },
      ),
      headers: {
        'Content-Type': assetObjectMimeType(mimeType),
        ...(mimeType === 'text/html' ? { 'Content-Disposition': 'attachment' } : {}),
        'If-None-Match': '*',
      },
    }));
  }

  async signRead(key: string, expiresAt: Date, now: Date): Promise<string> {
    return this.safe(() =>
      getSignedUrl(
        this.client,
        new GetObjectCommand({
          ...this.object(key),
          ...(key.endsWith('/original.html')
            ? { ResponseContentType: 'application/octet-stream', ResponseContentDisposition: 'attachment' }
            : {}),
        }),
        {
          expiresIn: Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
          signingDate: now,
        },
      ),
    );
  }

  async put(key: string, bytes: Uint8Array, mimeType = 'application/octet-stream'): Promise<void> {
    if (bytes.byteLength > MAX_ASSET_SIZE_BYTES) throw new AssetTooLargeError();
    await this.safe(() =>
      this.client.send(
        new PutObjectCommand({
          ...this.object(key),
          Body: bytes,
          ContentType: assetObjectMimeType(mimeType),
          ...(mimeType === 'text/html' ? { ContentDisposition: 'attachment' } : {}),
          IfNoneMatch: '*',
        }),
        { abortSignal: AbortSignal.timeout(30_000) },
      ),
    );
  }

  async inspect(key: string) {
    return this.safe(async () => {
      let result;
      try {
        result = await this.client.send(new HeadObjectCommand(this.object(key)), {
          abortSignal: AbortSignal.timeout(30_000),
        });
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          '$metadata' in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404
        )
          return null;
        throw error;
      }
      if (result.ContentLength === undefined || !result.ETag)
        throw new InvalidAssetContentError('Upload object metadata is incomplete.');
      if (result.ContentLength > MAX_ASSET_SIZE_BYTES) throw new AssetTooLargeError();
      return {
        size: result.ContentLength,
        mimeType: result.ContentType ?? '',
        disposition: result.ContentDisposition,
        etag: result.ETag,
      };
    });
  }

  async read(key: string, etag?: string): Promise<Uint8Array> {
    return this.safe(async () => {
      const result = await this.client.send(
        new GetObjectCommand({ ...this.object(key), ...(etag ? { IfMatch: etag } : {}) }),
        { abortSignal: AbortSignal.timeout(30_000) },
      );
      const body = result.Body;
      if (!body) throw new InvalidAssetContentError('Upload object is missing.');
      // Count real stream bytes even if the server's HEAD/GET Content-Length is false.
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        if ((result.ContentLength ?? 0) > MAX_ASSET_SIZE_BYTES) throw new AssetTooLargeError();
        for await (const chunk of body as AsyncIterable<Uint8Array>) {
          size += chunk.byteLength;
          if (size > MAX_ASSET_SIZE_BYTES) throw new AssetTooLargeError();
          chunks.push(chunk);
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return bytes;
      } finally {
        if ('destroy' in body && typeof body.destroy === 'function') body.destroy();
      }
    });
  }

  async stream(key: string): Promise<AsyncIterable<Uint8Array>> {
    const body = await this.safe(async () => {
      const result = await this.client.send(new GetObjectCommand(this.object(key)), {
        abortSignal: AbortSignal.timeout(30_000),
      });
      if (!result.Body || (result.ContentLength ?? 0) > MAX_ASSET_SIZE_BYTES) throw new AssetStorageError();
      return result.Body as AsyncIterable<Uint8Array>;
    });
    return (async function* () {
      let size = 0;
      try {
        for await (const chunk of body) {
          size += chunk.byteLength;
          if (size > MAX_ASSET_SIZE_BYTES) throw new AssetStorageError();
          yield new Uint8Array(chunk);
        }
      } catch {
        throw new AssetStorageError();
      }
    })();
  }

  async remove(key: string): Promise<void> {
    await this.safe(() =>
      this.client.send(new DeleteObjectCommand(this.object(key)), { abortSignal: AbortSignal.timeout(30_000) }),
    );
  }
}
