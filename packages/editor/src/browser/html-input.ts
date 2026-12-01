export const MAX_HTML_SIZE_BYTES = 5 * 1024 * 1024;

export function decodeHtmlInput(bytes: Uint8Array, filename: string) {
  if (!/\.html?$/i.test(filename)) throw new Error('请选择 .html 或 .htm 文件。');
  if (bytes.byteLength > MAX_HTML_SIZE_BYTES) throw new Error('HTML 超过 5 MB，请缩小文件或代码。');
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('无法读取 UTF-8 文件，请转换编码后重试。');
  }
  if (!source.trim() || source.includes('\0')) throw new Error('HTML 内容为空或包含无效字符，请检查文件。');
  return { source, filename, title: filename.replace(/\.html?$/i, '').slice(0, 200) || 'HTML 内容' };
}

export function encodedHtmlSource(source: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(source);
}

/** Only parse title text; never mount or parse the untrusted document into the app DOM. */
export function suggestHtmlTitle(source: string, filename = 'content.html'): string {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(source);
  if (match) {
    const decoder = document.createElement('textarea');
    decoder.innerHTML = match[1]!.replace(/</g, '&lt;');
    const title = decoder.value.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (title) return title;
  }
  return filename === 'content.html' ? 'HTML 内容' : filename.replace(/\.html?$/i, '').slice(0, 200) || 'HTML 内容';
}

export function unwrapHtmlCode(source: string): string {
  return /^\s*(`{3,}|~{3,})(?:html)?[^\S\n]*\n([\s\S]*?)\n\1\s*$/i.exec(source)?.[2] ?? source;
}
