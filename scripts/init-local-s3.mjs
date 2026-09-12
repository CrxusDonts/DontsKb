#!/usr/bin/env node

import { S3Client, HeadBucketCommand, CreateBucketCommand } from '@aws-sdk/client-s3';
import { pathToFileURL } from 'node:url';

// This initializer can reach only the local MinIO port, never an application's R2 endpoint.
export async function initializeLocalS3(environment = process.env) {
  const port = environment.MINIO_API_PORT || '59020';
  const bucket = environment.MINIO_BUCKET || 'dontskb-local';
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('MINIO_API_PORT must be a valid local TCP port.');
  }
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('MINIO_BUCKET must be a 3–63 character lowercase bucket name.');
  }
  if (!environment.MINIO_ROOT_USER || !environment.MINIO_ROOT_PASSWORD) {
    throw new Error('MINIO_ROOT_USER and MINIO_ROOT_PASSWORD are required.');
  }
  const client = new S3Client({
    endpoint: `http://127.0.0.1:${port}`,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: environment.MINIO_ROOT_USER, secretAccessKey: environment.MINIO_ROOT_PASSWORD },
    maxAttempts: 2,
  });
  try {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(10000) });
      return 'existing';
    } catch (error) {
      if (error?.$metadata?.httpStatusCode !== 404) throw error;
    }
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(10000) });
      return 'created';
    } catch (error) {
      if (error?.name === 'BucketAlreadyOwnedByYou') return 'existing';
      throw error;
    }
  } catch {
    // Raw SDK errors may include signed request details. Keep the CLI error credential-safe.
    throw new Error('Local MinIO bucket initialization failed; check service status and local credentials.');
  } finally {
    client.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  initializeLocalS3()
    .then(status => {
      console.log(`Local MinIO bucket ${status}; existing objects and access policy unchanged.`);
    })
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
