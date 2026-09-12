import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';

import { createBoundedImportStorage } from '../../../../../../src/modules/imports/interfaces/http/bounded-import-storage';

function upload(storage: ReturnType<typeof createBoundedImportStorage>, request: EventEmitter) {
  const stream = new PassThrough();
  const result = new Promise<{ buffer: Buffer; size: number }>((resolve, reject) => {
    storage._handleFile(request, { stream }, (error, info) => {
      if (error) reject(error);
      else if (info) resolve(info);
      else reject(new Error('Missing upload info'));
    });
  });
  return { stream, result };
}

describe('bounded import multipart storage', () => {
  it('retains exact bytes up to the aggregate limit across files', async () => {
    const storage = createBoundedImportStorage(6);
    const request = new EventEmitter();
    const first = upload(storage, request);
    first.stream.write(Buffer.from('ab'));
    first.stream.end(Buffer.from('c'));
    const second = upload(storage, request);
    second.stream.end(Buffer.from('def'));
    await expect(first.result).resolves.toEqual({ buffer: Buffer.from('abc'), size: 3 });
    await expect(second.result).resolves.toEqual({ buffer: Buffer.from('def'), size: 3 });
    expect(request.listenerCount('aborted')).toBe(0);
  });

  it('rejects a later file before retaining a chunk beyond the aggregate limit', async () => {
    const storage = createBoundedImportStorage(5);
    const request = new EventEmitter();
    const first = upload(storage, request);
    first.stream.end(Buffer.from('abc'));
    await first.result;
    const second = upload(storage, request);
    const assertion = expect(second.result).rejects.toThrow('总大小');
    second.stream.end(Buffer.from('def'));
    await assertion;
    const third = upload(storage, request);
    const rejected = expect(third.result).rejects.toThrow('总大小');
    third.stream.end(Buffer.from('x'));
    await rejected;
    expect(request.listenerCount('aborted')).toBe(0);
  });

  it('fails all concurrently buffered files once the request limit is exceeded', async () => {
    const storage = createBoundedImportStorage(3);
    const request = new EventEmitter();
    const first = upload(storage, request);
    const second = upload(storage, request);
    const failures = Promise.all([
      expect(first.result).rejects.toThrow('总大小'),
      expect(second.result).rejects.toThrow('总大小'),
    ]);
    first.stream.write(Buffer.from('abc'));
    second.stream.end(Buffer.from('d'));
    first.stream.end();
    await failures;
    expect(request.listenerCount('aborted')).toBe(0);
  });

  it('fails on request abort and releases its event handlers', async () => {
    const storage = createBoundedImportStorage(10);
    const request = new EventEmitter();
    const file = upload(storage, request);
    const assertion = expect(file.result).rejects.toThrow('中断');
    file.stream.write(Buffer.from('a'));
    request.emit('aborted');
    file.stream.end();
    await assertion;
    expect(request.listenerCount('aborted')).toBe(0);
    expect(file.stream.listenerCount('data')).toBe(0);
  });

  it('handles stream errors without retaining partial data', async () => {
    const storage = createBoundedImportStorage(10);
    const request = new EventEmitter();
    const file = upload(storage, request);
    const assertion = expect(file.result).rejects.toThrow('读取');
    file.stream.write(Buffer.from('a'));
    file.stream.destroy(new Error('private transport diagnostics'));
    await assertion;
    expect(request.listenerCount('aborted')).toBe(0);
  });

  it('isolates request budgets and removes completed file bytes on Multer cleanup', async () => {
    const storage = createBoundedImportStorage(3);
    for (let index = 0; index < 2; index += 1) {
      const file = upload(storage, new EventEmitter());
      file.stream.end(Buffer.from('abc'));
      const saved: { buffer?: Buffer; size: number } = await file.result;
      await new Promise<void>((resolve, reject) =>
        storage._removeFile({}, saved, error => (error ? reject(error) : resolve())),
      );
      expect(saved.buffer).toBeUndefined();
    }
  });
});
