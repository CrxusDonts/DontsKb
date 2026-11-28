type Emit = (type: string, fields: Record<string, unknown>) => void;

/** Owns protected image read requests for one editor host. */
export function createAssetPreview(emit: Emit) {
  let nextRequestId = 0;
  const receivers = new Map<number, (bytes?: string) => void>();

  function renderImage(dom: HTMLElement, assetId: string, mime: string, alt: string | (() => string)): () => void {
    if (!assetId || !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'].includes(mime))
      return () => {};
    let active = true;
    let pending: number | undefined;

    function showFailure(message: string) {
      if (!active || !dom.isConnected) return;
      const feedback = document.createElement('div');
      feedback.className = 'native-asset-preview-status';
      feedback.setAttribute('role', 'alert');
      const text = document.createElement('span');
      text.textContent = message;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = '重试';
      retry.setAttribute('aria-label', '重试加载图片');
      retry.addEventListener('click', load, { once: true });
      feedback.append(text, retry);
      dom.replaceChildren(feedback);
    }

    function load() {
      const requestId = ++nextRequestId;
      pending = requestId;
      const status = document.createElement('span');
      status.className = 'native-asset-preview-status';
      status.setAttribute('role', 'status');
      status.textContent = '正在加载图片…';
      dom.replaceChildren(status);
      receivers.set(requestId, bytes => {
        pending = undefined;
        if (!active || !dom.isConnected) return;
        if (!bytes) {
          showFailure('图片暂时无法加载。');
          return;
        }
        const image = document.createElement('img');
        image.addEventListener(
          'load',
          () => {
            if (!active || !dom.isConnected) return;
            image.alt = typeof alt === 'function' ? alt() : alt;
            dom.replaceChildren(image);
          },
          { once: true },
        );
        image.addEventListener('error', () => showFailure('图片无法解码。'), { once: true });
        image.src = `data:${mime};base64,${bytes}`;
      });
      // The first load can start before the node view has been attached.
      queueMicrotask(() => {
        if (receivers.has(requestId)) emit('assetRead', { assetId, requestId });
      });
    }

    load();
    return () => {
      active = false;
      if (pending !== undefined) receivers.delete(pending);
    };
  }

  return {
    renderImage,
    receive(requestId: number, bytes?: string) {
      receivers.get(requestId)?.(bytes);
      receivers.delete(requestId);
    },
    reset() {
      receivers.clear();
    },
  };
}
