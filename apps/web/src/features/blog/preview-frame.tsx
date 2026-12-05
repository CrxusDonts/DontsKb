import { Button } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { assetAccess } from '../assets/asset-access';
import { authenticatedFetch } from '../auth/auth-client';
import type { BlogPreview } from './blog-api';
export function PreviewFrame({
  origin,
  preview,
  onReady,
}: {
  origin: string;
  preview: BlogPreview;
  onReady: (ready: boolean) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [nonce, setNonce] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    const signal = assetAccess.scope(abort.signal);
    let sending = false;
    let rendered = false;
    setReady(false);
    setError('');
    onReady(false);
    const timeout = setTimeout(() => {
      if (!rendered) {
        setError('预览未能加载。');
        onReady(false);
      }
    }, 15000);
    const receive = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== 'null' || event.data?.nonce !== nonce)
        return;
      if (event.data.type === 'blog-preview-rendered') {
        rendered = true;
        clearTimeout(timeout);
        setError('');
        setReady(true);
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
          total += resource.size;
          if (
            total > 64 * 1024 * 1024 ||
            !['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'].includes(resource.mimeType)
          )
            throw new Error('预览图片超出支持范围。');
          const path = `/api/v1/publishing/previews/${encodeURIComponent(preview.id)}/media/${encodeURIComponent(resource.key!)}`;
          const response = await authenticatedFetch(new URL(path, getPlatform().apiOrigin), {
            signal,
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
          });
          if (!response.ok) throw new Error('预览资源不可读取。');
          const bytes = await response.arrayBuffer();
          if (bytes.byteLength !== resource.size) throw new Error('预览资源大小不一致。');
          media.push({ path, bytes, mimeType: resource.mimeType });
        }
        signal.throwIfAborted();
        frame.current?.contentWindow?.postMessage(
          { type: 'blog-preview', nonce, snapshot: preview.preview, html: preview.html, media },
          '*',
          media.map(file => file.bytes),
        );
      } catch {
        if (!signal.aborted) setError('无法加载预览资源。');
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
      {error ? (
        <div className="flex items-center gap-2 p-2">
          <span role="alert" className="text-sm text-kb-danger">
            {error}
          </span>
          <Button size="sm" onClick={() => setNonce(crypto.randomUUID())}>
            重新加载预览
          </Button>
        </div>
      ) : (
        !ready && (
          <p role="status" className="m-2 text-sm text-kb-fg-muted">
            <Spinner className="me-1.5 align-middle" />
            正在加载博客预览…
          </p>
        )
      )}
      <iframe
        key={nonce}
        ref={frame}
        title="博客发布预览"
        src={`${origin}/blog-preview#${nonce}`}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="h-[60vh] w-full rounded-kb-hero-panel border-[0.5px] border-kb-hairline bg-kb-reading-surface"
      />
    </>
  );
}
