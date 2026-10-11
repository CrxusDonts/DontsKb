import { useEffect, useRef, useState } from 'react';
import { assetAccess } from '../assets/asset-access';
import type { BlogPreview } from './blog-api';
export function PreviewFrame({
  origin,
  preview,
  onReady,
  onError,
}: {
  origin: string;
  preview: BlogPreview;
  onReady: (ready: boolean) => void;
  onError?: (message: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [nonce] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  useEffect(() => onError?.(error), [error, onError]);
  useEffect(() => {
    const abort = new AbortController();
    let sending = false;
    let rendered = false;
    onReady(false);
    const timeout = setTimeout(() => {
      if (!rendered) {
        setError('预览未能加载，请检查博客地址后重新预览。');
        onReady(false);
      }
    }, 15_000);
    const receive = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin || event.data?.nonce !== nonce)
        return;
      if (event.data.type === 'blog-preview-rendered') {
        rendered = true;
        clearTimeout(timeout);
        setError('');
        onReady(true);
        return;
      }
      if (event.data.type !== 'blog-preview-ready' || sending) return;
      sending = true;
      try {
        const media: { path: string; bytes: ArrayBuffer; mimeType: string }[] = [];
        let total = 0;
        for (const resource of preview.resources.filter(
          value => value.key && ['image', 'cover', 'avatar'].includes(value.role),
        )) {
          if ((total += resource.size) > 64 * 1024 * 1024) throw new Error('预览图片过多，请减少图片后重试。');
          const blob = await assetAccess.load(resource.assetId, abort.signal);
          if (blob.size !== resource.size) throw new Error('预览资源大小不一致。');
          const bytes = await blob.arrayBuffer();
          media.push({
            path: `/media/${preview.ownerId}/${preview.version}/${resource.key}`,
            bytes,
            mimeType: resource.mimeType,
          });
        }
        abort.signal.throwIfAborted();
        frame.current?.contentWindow?.postMessage(
          { type: 'blog-preview', nonce, article: preview.article, site: preview.site, media },
          origin,
          media.map(file => file.bytes),
        );
      } catch {
        if (!abort.signal.aborted) setError('无法加载预览资源，请重新预览。');
      }
    };
    const listener = (event: MessageEvent) => {
      void receive(event);
    };
    window.addEventListener('message', listener);
    return () => {
      clearTimeout(timeout);
      abort.abort();
      window.removeEventListener('message', listener);
    };
  }, [origin, preview, nonce, onReady]);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <iframe
        ref={frame}
        title="博客发布预览"
        src={`${origin}/preview#${nonce}`}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
        className="h-[60vh] w-full rounded-xl border border-subtle"
      />
    </>
  );
}
