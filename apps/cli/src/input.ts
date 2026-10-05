import { readFile } from 'node:fs/promises';
import { CliError } from './errors.js';

const canceled = () => new CliError('canceled', 'Input reading was interrupted.');

export async function readTextInput(value: string | undefined, flag: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw canceled();
  if (value === undefined) throw new CliError('usage', `--${flag} is required.`);
  if (value === '-') return readStdin(signal);
  try {
    return await readFile(value, { encoding: 'utf8', ...(signal ? { signal } : {}) });
  } catch {
    if (signal?.aborted) throw canceled();
    throw new CliError('usage', `Cannot read ${value}.`);
  }
}

function readStdin(signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    let value = '';
    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const onData = (chunk: string) => {
      value += chunk;
    };
    const onEnd = () => {
      cleanup();
      resolve(value);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      cleanup();
      input.pause();
      value = '';
      reject(canceled());
    };
    if (signal?.aborted) {
      reject(canceled());
      return;
    }
    input.setEncoding('utf8');
    signal?.addEventListener('abort', onAbort, { once: true });
    input.on('data', onData);
    input.once('end', onEnd);
    input.once('error', onError);
    if (input.readableEnded) onEnd();
  });
}

/** Bounded binary stdin for immutable resources; reject before UTF-8 replacement can hide invalid bytes. */
export function readBytesInput(value: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
  if (value !== '-') throw new CliError('usage', 'Binary input currently requires stdin (-).');
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    const chunks: Buffer[] = [];
    let size = 0;
    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (error: Error) => {
      cleanup();
      input.pause();
      chunks.length = 0;
      reject(error);
    };
    const onData = (chunk: Buffer | string) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += bytes.byteLength;
      if (size > maxBytes) {
        fail(new CliError('usage', 'HTML exceeds the 5 MiB limit.'));
        return;
      }
      chunks.push(bytes);
    };
    const onEnd = () => {
      cleanup();
      resolve(new Uint8Array(Buffer.concat(chunks, size)));
    };
    const onError = (error: Error) => fail(error);
    const onAbort = () => fail(canceled());
    if (signal?.aborted) {
      reject(canceled());
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    input.on('data', onData);
    input.once('end', onEnd);
    input.once('error', onError);
    if (input.readableEnded) onEnd();
  });
}
