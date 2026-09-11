export const DIAGRAM_EMBED_URL =
  'https://embed.diagrams.net/?embed=1&proto=json&spin=1&libraries=1&noSaveBtn=1&saveAndExit=1&ui=atlas&lang=zh';
export function validateDiagramXml(xml: unknown): string {
  if (
    typeof xml !== 'string' ||
    new TextEncoder().encode(xml).length > 2 * 1024 * 1024 ||
    /<!DOCTYPE|<!ENTITY/i.test(xml)
  )
    throw new Error('图表源文件无效或超过 2 MB。');
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<(?:mxfile|mxGraphModel)[\s>]/.test(xml)) throw new Error('图表源文件格式无效。');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error('图表 XML 无法解析。');
  return xml;
}
export function diagramPng(data: unknown): File {
  if (typeof data !== 'string' || !data.startsWith('data:image/png;base64,') || data.length > 28 * 1024 * 1024)
    throw new Error('图表预览格式无效。');
  const bytes = Uint8Array.from(atob(data.slice(22)), c => c.charCodeAt(0));
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value))
    throw new Error('图表预览不是 PNG 图片。');
  const view = new DataView(bytes.buffer);
  let offset = 8;
  let header = false;
  let pixels = false;
  let end = false;
  while (offset + 12 <= bytes.length) {
    const size = view.getUint32(offset);
    if (size > bytes.length - offset - 12) throw new Error('图表预览 PNG 数据不完整。');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset === 8) {
      if (type !== 'IHDR' || size !== 13 || view.getUint32(offset + 8) === 0 || view.getUint32(offset + 12) === 0)
        throw new Error('图表预览 PNG 头部无效。');
      header = true;
    }
    if (type === 'IDAT') pixels = true;
    offset += size + 12;
    if (type === 'IEND') {
      end = size === 0 && offset === bytes.length;
      break;
    }
  }
  if (!header || !pixels || !end) throw new Error('图表预览 PNG 数据不完整。');
  return new File([bytes], 'diagram.png', { type: 'image/png' });
}
export function diagramMessage(
  event: MessageEvent,
  source: Window | null | undefined,
  origin: string,
): Record<string, unknown> | null {
  if (
    !source ||
    event.source !== source ||
    event.origin !== origin ||
    typeof event.data !== 'string' ||
    event.data.length > 28 * 1024 * 1024
  )
    return null;
  try {
    const value: unknown = JSON.parse(event.data);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
