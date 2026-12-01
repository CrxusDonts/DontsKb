export const coverImageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'] as const;

function detectType(bytes: Uint8Array) {
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (bytes.length >= 16 && ascii(4, 4) === 'ftyp') {
    const end = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
    if (end < 16 || end > bytes.length || end % 4) return;
    for (let offset = 8; offset + 4 <= end; offset += 4)
      if (offset !== 12 && ['avif', 'avis'].includes(ascii(offset, 4))) return 'image/avif';
  }
}

export async function blogCoverFile(file: File): Promise<File> {
  if (!file.size || file.size > 6 * 1024 * 1024) throw new Error('请选择不超过 6 MiB 的非空图片。');
  const type = detectType(new Uint8Array(await file.arrayBuffer()));
  if (!type) throw new Error('请选择有效的 PNG、JPEG、WebP、GIF 或 AVIF 图片。');
  if (file.type && file.type !== 'application/octet-stream' && file.type !== type)
    throw new Error('图片内容与标注类型不符。');
  const name =
    file.name
      .split(/[/\\]/)
      .at(-1)
      ?.replace(/[\u0000-\u001f\u007f]/g, '')
      .trim() || '封面';
  return name === file.name && type === file.type
    ? file
    : new File([file], name, { type, lastModified: file.lastModified });
}
