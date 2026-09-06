function safeFilename(filename: string): string {
  const basename = filename.replaceAll('\\', '/').split('/').at(-1) ?? '';
  const cleaned = basename.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return !cleaned || cleaned === '.' || cleaned === '..' ? 'attachment' : cleaned;
}

export function documentExportPath(id: string): string {
  return `documents/${id}.md`;
}

export function assetExportPath(id: string, filename: string): string {
  return `assets/${id}/${safeFilename(filename)}`;
}

export function relativeAssetHref(path: string): string {
  return `../${path.split('/').map(encodeURIComponent).join('/')}`;
}
