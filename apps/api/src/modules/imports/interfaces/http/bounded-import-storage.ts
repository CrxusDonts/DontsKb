import type { EventEmitter } from 'node:events';
import type { Readable } from 'node:stream';

import {
  ImportArchiveInvalidError,
  ImportLimitExceededError,
  MAX_IMPORT_INPUT_BYTES,
} from '../../application/workspace-import-parser';

type Request = EventEmitter & { aborted?: boolean };
type StoredFile = { buffer: Buffer; size: number };
type Callback = (error: Error | null, info?: StoredFile) => void;
type RequestBudget = {
  bytes: number;
  failure: Error | null;
  pending: Set<(error: Error) => void>;
  abort: () => void;
};

/** Multer memory storage with one shared budget across every file in a request. */
export function createBoundedImportStorage(maximumBytes = MAX_IMPORT_INPUT_BYTES) {
  const requests = new WeakMap<Request, RequestBudget>();
  const failRequest = (budget: RequestBudget, error: Error) => {
    budget.failure ??= error;
    for (const fail of [...budget.pending]) fail(budget.failure);
  };

  return {
    _handleFile(request: Request, file: { stream: Readable }, callback: Callback): void {
      let budget = requests.get(request);
      if (budget === undefined) {
        const created: RequestBudget = {
          bytes: 0,
          failure: null,
          pending: new Set(),
          abort: () => failRequest(created, new ImportArchiveInvalidError('导入上传已中断。')),
        };
        requests.set(request, created);
        budget = created;
      }
      if (request.aborted) budget.abort();
      if (budget.failure !== null) {
        callback(budget.failure);
        file.stream.resume();
        return;
      }
      const currentBudget = budget;
      let chunks: Buffer[] = [];
      let size = 0;
      let complete = false;
      const finish = (error: Error | null, info?: StoredFile) => {
        if (complete) return;
        complete = true;
        file.stream.off('data', data);
        file.stream.off('end', end);
        file.stream.off('error', failed);
        file.stream.off('close', closed);
        currentBudget.pending.delete(fail);
        if (currentBudget.pending.size === 0) request.off('aborted', currentBudget.abort);
        chunks = [];
        if (error) file.stream.resume();
        callback(error, info);
      };
      const fail = (error: Error) => finish(error);
      const data = (chunk: Buffer) => {
        if (chunk.byteLength > maximumBytes - currentBudget.bytes) {
          failRequest(currentBudget, new ImportLimitExceededError('导入文件总大小超过上传限制。'));
          return;
        }
        currentBudget.bytes += chunk.byteLength;
        size += chunk.byteLength;
        chunks.push(chunk);
      };
      const end = () => finish(null, { buffer: Buffer.concat(chunks, size), size });
      const failed = () => failRequest(currentBudget, new ImportArchiveInvalidError('无法读取导入上传内容。'));
      const closed = () => {
        if (!complete) failRequest(currentBudget, new ImportArchiveInvalidError('导入上传已中断。'));
      };
      if (currentBudget.pending.size === 0) request.once('aborted', currentBudget.abort);
      currentBudget.pending.add(fail);
      file.stream.on('data', data);
      file.stream.once('end', end);
      file.stream.once('error', failed);
      file.stream.once('close', closed);
    },
    _removeFile(_request: object, file: { buffer?: Buffer }, callback: (error?: Error | null) => void): void {
      delete file.buffer;
      callback(null);
    },
  };
}
