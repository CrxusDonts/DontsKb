import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useEffect, useRef, useState } from 'react';
import type { CodeArtifact, CodeArtifactApi } from './code-artifact-api';

export function CodeSourceViewer({
  artifact,
  api,
  close,
}: {
  artifact: CodeArtifact;
  api: CodeArtifactApi;
  close: () => void;
}) {
  const trigger = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const [fileId, setFileId] = useState(
    artifact.files.find(file => file.role === 'source')?.asset.id ?? artifact.files[0]?.asset.id,
  );
  const selected = artifact.files.find(file => file.asset.id === fileId);
  const [bytes, setBytes] = useState<Uint8Array>();
  const [image, setImage] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setBytes(undefined);
    setText(null);
    setError('');
    void api
      .readFile(selected.asset, controller.signal)
      .then(content => {
        if (controller.signal.aborted) return;
        setBytes(content);
        try {
          setText(new TextDecoder('utf-8', { fatal: true }).decode(content));
        } catch {
          setText(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('文件读取失败，选择和版本已保留。');
      });
    return () => controller.abort();
  }, [selected?.asset.id, api, retry]);
  useEffect(() => {
    const header = bytes && bytes.length >= 33 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
    const width = header?.getUint32(16) ?? 0,
      height = header?.getUint32(20) ?? 0;
    const png =
      bytes &&
      header &&
      [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every((value, index) => bytes[index] === value) &&
      width > 0 &&
      height > 0 &&
      width <= 8192 &&
      height <= 8192 &&
      width * height <= 16777216;
    if (!png) {
      setImage(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [bytes]);
  async function download() {
    if (!selected || !bytes) return;
    setDownloading(true);
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: 'application/octet-stream' }));
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = selected.asset.fileName;
      anchor.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloading(false);
    }
  }
  let end = Math.min(text?.length ?? 0, 262144);
  if (text && end < text.length && /[\uDC00-\uDFFF]/.test(text[end] ?? '')) end--;
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="lg"
        className="max-h-[90dvh] min-w-0"
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
        }}
      >
        <DialogTitle>
          {artifact.title} · v{artifact.version}
        </DialogTitle>
        <DialogDescription>查看保存的源码、依赖和结果文件。HTML 与 SVG 以文本显示。</DialogDescription>
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <div aria-label="作品文件" className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
            {artifact.files.map(file => (
              <Button
                key={file.asset.id}
                size="sm"
                variant={file.asset.id === fileId ? 'secondary' : 'ghost'}
                aria-pressed={file.asset.id === fileId}
                onClick={() => setFileId(file.asset.id)}
              >
                {file.relativePath}
              </Button>
            ))}
          </div>
          {error ? (
            <div role="alert" className="text-sm text-kb-danger">
              {error}
              <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
                重新加载文件
              </Button>
            </div>
          ) : bytes === undefined ? (
            <p role="status" className="text-sm text-kb-fg-muted">
              正在读取文件…
            </p>
          ) : image ? (
            <div className="max-h-[55dvh] overflow-auto rounded-kb-control border border-kb-line bg-kb-subtle p-2">
              <img
                src={image}
                alt={selected?.relativePath ?? '作品图片'}
                className="mx-auto block max-w-full object-contain"
              />
            </div>
          ) : text !== null ? (
            <pre
              aria-label="源代码"
              tabIndex={0}
              className="m-0 max-h-[55dvh] min-h-40 overflow-auto rounded-kb-control border border-kb-line bg-kb-subtle p-4 text-xs leading-relaxed text-kb-fg"
            >
              <code>{text.slice(0, end)}</code>
            </pre>
          ) : (
            <p className="rounded-kb-control bg-kb-subtle p-4 text-sm text-kb-fg-muted">
              这是二进制文件，可下载原文件查看。
            </p>
          )}
          {text && end < text.length && (
            <p className="text-xs text-kb-fg-muted">预览显示前 {end.toLocaleString()} 个字符，下载可获得完整内容。</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-kb-fg-muted">
            <span className="min-w-0 break-all">
              {selected?.relativePath} · {selected ? `${selected.asset.size.toLocaleString()} 字节` : ''}
            </span>
            <div className="flex gap-2">
              <Button size="sm" disabled={!bytes || downloading} onClick={() => void download()}>
                下载原文件
              </Button>
              <Button size="sm" variant="ghost" onClick={close}>
                关闭文件
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
