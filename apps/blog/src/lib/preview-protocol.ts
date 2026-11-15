/** The parent and its origin must both match before accepting private preview content. */
export function validPreviewNonce(nonce: string): boolean {
  return /^[a-f0-9-]{36}$/.test(nonce);
}

export function acceptsPreviewMessage(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  parentWindow: Window,
  origins: readonly string[],
  nonce: string,
): boolean {
  return (
    validPreviewNonce(nonce) &&
    event.source === parentWindow &&
    origins.includes(event.origin) &&
    event.data?.type === 'blog-preview' &&
    event.data.nonce === nonce
  );
}
