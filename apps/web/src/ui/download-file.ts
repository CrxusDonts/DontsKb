export function downloadFile(content: BlobPart, fileName: string) {
  const safeName = (fileName.split('/').pop() || 'download').replace(/[\x00-\x1f/\\]/g, '_');
  const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
