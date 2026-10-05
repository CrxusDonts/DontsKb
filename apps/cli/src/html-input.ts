import { createHash } from 'node:crypto';
import { CliError } from './errors.js';
import { inspectAssetFile, type InspectedFile } from './resources.js';
import { readBytesInput } from './input.js';

export const MAX_HTML_BYTES = 5 * 1024 * 1024;

/** Files and stdin stay byte-for-byte intact; no Markdown unwrapping or execution. */
export async function inspectHtmlInput(
  file: string,
  filename: string | undefined,
  signal: AbortSignal,
): Promise<InspectedFile> {
  if (file !== '-') {
    if (filename !== undefined) throw new CliError('usage', '--filename only applies to --file -.');
    return inspectAssetFile(file, { expect: 'html' });
  }
  const name = filename ?? 'content.html';
  if (!/^[^/\\\0]+\.html?$/i.test(name))
    throw new CliError('usage', '--filename requires a basename ending in .html or .htm.');
  const bytes = await readBytesInput(file, MAX_HTML_BYTES, signal);
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new CliError('usage', 'HTML must be valid UTF-8.');
  }
  if (!source.trim() || source.includes('\0'))
    throw new CliError('usage', 'HTML must be non-empty UTF-8 without NUL bytes.');
  return {
    path: '-',
    filename: name,
    mimeType: 'text/html',
    bytes,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

export function htmlDefaultTitle(filename: string, unnamedStdin = false): string {
  return unnamedStdin ? 'HTML 内容' : filename.replace(/\.html?$/i, '').slice(0, 200) || 'HTML 内容';
}
