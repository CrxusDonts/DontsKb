import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseVersionedDocument } from '@dontskb/editor';
import type { CreateDocumentInput, Identity } from '@dontskb/sdk';
import { CliError } from './errors.js';
import { readJsonFile, writeJsonAtomic } from './files.js';
import type { Layout } from './paths.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function requireUuid(value: string, label: string): string {
  if (!UUID.test(value)) throw new CliError('usage', `${label} requires a UUID.`);
  return value;
}
export type HtmlCreationReceipt = {
  documentId: string;
  title: string;
  revision: number;
  status: string;
  operationId: string;
  webUrl: string;
};
export type HtmlCreation = {
  version: 1;
  baseUrl: string;
  identity: Identity;
  request: CreateDocumentInput & { operationId: string };
  digest: string;
  createdAt: string;
  receipt?: HtmlCreationReceipt;
};
export function creationDigest(request: CreateDocumentInput): string {
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}
export function htmlCreationStore(layout: Layout, profile: string) {
  const dir = join(layout.profile(profile).dir, 'html-creations');
  const path = (id: string) => join(dir, `${requireUuid(id, 'Operation ID')}.json`);
  const read = async (id: string): Promise<HtmlCreation> => {
    let record: HtmlCreation | null;
    try {
      record = await readJsonFile<HtmlCreation>(path(id));
      if (!record) throw new CliError('not_found', `HTML creation ${id} was not found.`);
      if (
        record.version !== 1 ||
        record.request?.operationId !== id ||
        typeof record.baseUrl !== 'string' ||
        !record.identity?.userId ||
        !record.identity.workspaceId ||
        typeof record.createdAt !== 'string' ||
        record.request.contentSchemaVersion === undefined ||
        record.request.contentSchemaVersion < 8 ||
        record.digest !== creationDigest(record.request)
      )
        throw new Error();
      parseVersionedDocument(record.request.content, record.request.contentSchemaVersion);
      if (
        record.receipt &&
        (record.receipt.operationId !== id ||
          !UUID.test(record.receipt.documentId) ||
          !Number.isSafeInteger(record.receipt.revision) ||
          record.receipt.revision < 1)
      )
        throw new Error();
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError(
        'local_io',
        `Cannot validate HTML creation ${id}. Preserve the recovery record and inspect it before retrying.`,
      );
    }
    return record;
  };
  return {
    read,
    save: (record: HtmlCreation) => writeJsonAtomic(path(record.request.operationId), record),
    async pending(limit: number) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
      const records = await Promise.all(
        names
          .filter(name => name.endsWith('.json') && UUID.test(name.slice(0, -5)))
          .map(name => read(name.slice(0, -5))),
      );
      return records
        .filter(record => !record.receipt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map(record => ({
          operationId: record.request.operationId,
          title: record.request.title,
          parentId: record.request.parentId ?? null,
          baseUrl: record.baseUrl,
          createdAt: record.createdAt,
        }));
    },
  };
}
