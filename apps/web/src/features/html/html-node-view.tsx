import { HtmlEmbed, type HtmlEmbedAttributes, parseHtmlEmbedAttributes } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem as MenuItem,
} from '@dontskb/ui/kit/dropdown-menu';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { closeHistory } from '@tiptap/pm/history';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Code, Download, Ellipsis, Maximize2, Pause, Pencil, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { formatAssetSize } from '../../ui/format-bytes';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import type { AssetApi } from '../assets/asset-api';
import { useAssetContent } from '../assets/asset-content';
import { ImagePresentationFrame } from '../assets/image-controls';
import { authSession } from '../auth/auth-client';
import { useEditorEditable } from '../editor/editability-context';
import { HtmlDialog, rememberHtmlDialogTrigger } from './html-dialog';
import type { HtmlDraft } from './html-draft-store';
import { decodeHtmlInput } from '@dontskb/editor/browser/html-input';
import { HtmlPreview } from './html-preview';
import { useHtmlPreviewPolicy } from './html-preview-policy';
import { useHtmlServices } from './html-services';
import '../editor/editor-content.css';

interface LoadedHtml {
  assetId: string;
  owner: string;
  source?: string;
  bytes?: Uint8Array<ArrayBuffer>;
  error?: string;
}
interface EditTarget {
  initial: HtmlDraft;
  generation: number;
  owner: string;
  assetApi: AssetApi;
  assetId: string;
  blockId: string;
  sessionCurrent: () => boolean;
}

export function HtmlNodeView({ node, editor, getPos }: NodeViewProps) {
  const attrs = parseHtmlEmbedAttributes(node.attrs);
  const editable = useEditorEditable(editor);
  const services = useHtmlServices();
  const assets = useAssetContent();
  const owner = `${services?.workspaceId ?? ''}:${services?.documentId ?? ''}`;
  const generation = useRef(0);
  const latest = useRef({ attrs, services, owner });
  latest.current = { attrs, services, owner };
  const [loaded, setLoaded] = useState<LoadedHtml>({ assetId: attrs.assetId, owner });
  const [runtimeVersion, setRuntimeVersion] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const previewPolicy = useHtmlPreviewPolicy();
  const [paused, setPaused] = useState(previewPolicy === 'manual');
  const [expanded, setExpanded] = useState(false);
  const [inView, setInView] = useState(true);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [actionError, setActionError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const downloadUrl = useRef<string | null>(null);
  const current =
    loaded.assetId === attrs.assetId && loaded.owner === owner ? loaded : { assetId: attrs.assetId, owner };
  const ready = current.source !== undefined && current.bytes !== undefined && !signedOut;

  useEffect(() => {
    const controller = new AbortController();
    const requestGeneration = ++generation.current;
    setLoaded({ assetId: attrs.assetId, owner });
    setExpanded(false);
    setActionError('');
    const unsubscribe = assets.subscribe(event => {
      if (event !== 'signed-out') return;
      controller.abort();
      generation.current += 1;
      setSignedOut(true);
      setLoaded({ assetId: attrs.assetId, owner, error: '登录已结束，请重新登录。' });
      setEditTarget(null);
      setExpanded(false);
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = null;
    });
    if (!signedOut)
      void (async () => {
        try {
          const resource = await assets.load(attrs.assetId, controller.signal);
          try {
            controller.signal.throwIfAborted();
            const response = await fetch(resource.url, { signal: controller.signal, credentials: 'omit' });
            if (!response.ok) throw new Error('content unavailable');
            const bytes = new Uint8Array(await response.arrayBuffer());
            const decoded = decodeHtmlInput(bytes, attrs.filename);
            controller.signal.throwIfAborted();
            if (requestGeneration !== generation.current) return;
            setLoaded({ assetId: attrs.assetId, owner, source: decoded.source, bytes });
          } finally {
            resource.release();
          }
        } catch {
          if (!controller.signal.aborted && requestGeneration === generation.current)
            setLoaded({ assetId: attrs.assetId, owner, error: '无法加载 HTML 源文件，请重试。' });
        }
      })();
    return () => {
      controller.abort();
      generation.current += 1;
      unsubscribe();
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = null;
    };
  }, [assets, attrs.assetId, attrs.filename, owner, attempt, signedOut]);

  useEffect(() => setEditTarget(null), [owner]);
  useEffect(() => {
    if (!container.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setInView(entries.some(entry => entry.isIntersecting)), {
      rootMargin: '200px',
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [expanded]);

  const positionFor = (assetId: string, blockId: string) => {
    if (editor.isDestroyed || !editor.isEditable) throw new Error('当前页面已无法编辑，HTML 草稿已保留。');
    const position = getPos();
    if (typeof position !== 'number') throw new Error('原 HTML 区块已移除，草稿已保留。');
    const currentNode = editor.state.doc.nodeAt(position);
    if (
      !currentNode ||
      currentNode.type.name !== 'htmlEmbed' ||
      currentNode.attrs.blockId !== blockId ||
      currentNode.attrs.assetId !== assetId
    )
      throw new Error('原 HTML 区块已变化，草稿已保留。');
    return { position, currentNode };
  };
  const openEditor = () => {
    if (!ready || !services || !current.bytes || current.source === undefined) return;
    const key = `html:${services.workspaceId}:${services.documentId}:edit:${attrs.blockId}`;
    setEditTarget({
      generation: generation.current,
      owner,
      assetApi: services.assetApi,
      assetId: attrs.assetId,
      blockId: attrs.blockId,
      sessionCurrent: authSession.createSessionGuard(),
      initial: {
        key,
        version: 1,
        revision: crypto.randomUUID(),
        sourceRevision: crypto.randomUUID(),
        source: current.source,
        bytes: current.bytes,
        filename: attrs.filename,
        title: attrs.title,
        caption: attrs.caption ?? '',
        height: attrs.height,
        externalResources: attrs.externalResources,
        updatedAt: Date.now(),
      },
    });
  };
  const replace = async (next: HtmlEmbedAttributes) => {
    const target = editTarget;
    const targetServices = services;
    if (
      !target ||
      !targetServices ||
      target.generation !== generation.current ||
      !target.sessionCurrent() ||
      latest.current.owner !== target.owner ||
      latest.current.services?.assetApi !== target.assetApi
    )
      throw new Error('页面或登录状态已变化，HTML 草稿已保留。');
    const { position, currentNode } = positionFor(target.assetId, target.blockId);
    editor.view.dispatch(
      closeHistory(editor.state.tr).setNodeMarkup(position, undefined, {
        ...currentNode.attrs,
        ...next,
        blockId: currentNode.attrs.blockId,
      }),
    );
    editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const download = async () => {
    if (!current.bytes || !ready) return;
    setActionError('');
    const downloadedGeneration = generation.current;
    const blob = new Blob([current.bytes], { type: 'text/html' });
    try {
      if (getPlatform().kind !== 'web') {
        const { saveNativeFile } = await import('../../platform/save-file');
        if (downloadedGeneration !== generation.current) return;
        await saveNativeFile(blob, attrs.filename);
        return;
      }
      const url = URL.createObjectURL(blob);
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = url;
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attrs.filename;
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
      setTimeout(() => {
        URL.revokeObjectURL(url);
        if (downloadUrl.current === url) downloadUrl.current = null;
      }, 0);
    } catch {
      setActionError('下载失败，请重试。');
    }
  };
  const toolbar = (
    <div className="html-block-toolbar flex flex-nowrap items-center gap-1.5 border-b border-kb-line bg-kb-sidebar px-2.5 py-1.5 font-kb-ui text-kb-fg">
      <div className="html-block-identity flex min-w-0 flex-1 items-center gap-1.5 [&>strong]:truncate [&>strong]:text-[12.5px] [&>strong]:font-medium">
        <strong>{attrs.title}</strong>
        <span className="hidden shrink-0 rounded border border-kb-line bg-kb-surface px-1.5 py-0.5 font-kb-mono text-[10px] leading-none text-kb-fg-faint sm:inline-block">
          sandbox="allow-scripts"
        </span>
      </div>
      <div role="group" aria-label="HTML 查看方式">
        <Button
          size="sm"
          className="min-h-7"
          aria-pressed={mode === 'preview'}
          aria-label="预览"
          onClick={() => setMode('preview')}
        >
          预览
        </Button>
        <Button
          size="sm"
          className="min-h-7"
          aria-pressed={mode === 'source'}
          aria-label="源码"
          onClick={() => setMode('source')}
        >
          <Code size={16} aria-hidden="true" />
          源码
        </Button>
      </div>
      <div className="html-block-actions flex shrink-0 items-center gap-1">
        <div className="html-primary-actions flex shrink-0 items-center gap-1">
          {editable && services && (
            <Button
              size="sm"
              variant="ghost"
              className="size-7 p-0 pointer-coarse:size-11"
              onClick={event => {
                rememberHtmlDialogTrigger(event.currentTarget);
                openEditor();
              }}
              disabled={!ready}
            >
              <Pencil size={16} aria-hidden="true" />
              <span className="sr-only">编辑 HTML</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="size-7 p-0 pointer-coarse:size-11"
            onClick={() => setExpanded(value => !value)}
            disabled={!ready}
            aria-label={expanded ? '关闭展开 HTML' : '展开 HTML'}
          >
            {expanded ? <X size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </Button>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="block-options-trigger size-7 rounded-[7px] p-0"
              aria-label="HTML 更多操作"
            >
              <Ellipsis size={18} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <MenuItem onSelect={() => setMode(value => (value === 'preview' ? 'source' : 'preview'))}>
              <Code size={16} aria-hidden="true" />
              {mode === 'preview' ? '查看 HTML 源码' : '返回 HTML 预览'}
            </MenuItem>
            {editable && services && (
              <MenuItem
                disabled={!ready}
                onSelect={() => {
                  rememberHtmlDialogTrigger(
                    container.current?.querySelector<HTMLElement>('[aria-label="HTML 更多操作"]') ?? container.current!,
                  );
                  openEditor();
                }}
              >
                <Pencil size={16} aria-hidden="true" />
                编辑 HTML
              </MenuItem>
            )}
            <MenuItem disabled={!ready} onClick={() => setExpanded(value => !value)}>
              <Maximize2 size={16} aria-hidden="true" />
              {expanded ? '收起 HTML 画布' : '展开 HTML 画布'}
            </MenuItem>

            {mode === 'preview' && (
              <MenuItem
                onClick={() => setPaused(value => !value)}
                disabled={!ready}
                aria-label={paused ? '重新运行预览' : '暂停预览'}
              >
                {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
                {paused ? '重新运行' : '暂停'}
              </MenuItem>
            )}
            {mode === 'preview' && !paused && (
              <MenuItem onClick={() => setRuntimeVersion(value => value + 1)} disabled={!ready}>
                重启预览
              </MenuItem>
            )}
            {mode === 'source' && (
              <MenuItem
                disabled={!ready}
                onClick={() => {
                  if (current.source !== undefined)
                    void navigator.clipboard
                      .writeText(current.source)
                      .catch(() => setActionError('复制失败，请选择源码复制。'));
                }}
              >
                复制源码
              </MenuItem>
            )}
            <MenuItem onClick={() => void download()} disabled={!ready} aria-label={`下载 ${attrs.filename}`}>
              <Download size={16} aria-hidden="true" />
              下载
            </MenuItem>

            <div className="border-t border-solid border-kb-line px-3 py-2 text-xs leading-5 text-kb-fg-muted">
              <div>
                {attrs.caption || attrs.filename} · {formatAssetSize(attrs.size)}
              </div>
              <div>隔离运行 · {attrs.externalResources ? '允许经检查的外部资源' : '禁用外部网络资源'}</div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
  const content = (shownHeight: number | string = attrs.height) =>
    ready && current.source !== undefined ? (
      mode === 'source' ? (
        <Textarea
          readOnly
          aria-label="HTML 源码"
          spellCheck={false}
          className="box-border block min-h-70 w-full resize-none border-0 bg-kb-surface p-4 font-mono text-base leading-6 text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary sm:text-sm"
          style={{ height: expanded ? '100%' : shownHeight }}
          value={current.source}
        />
      ) : (
        <HtmlPreview
          key={runtimeVersion}
          source={current.source}
          title={attrs.title}
          externalResources={attrs.externalResources}
          active={!paused && !editTarget && (inView || expanded)}
          height={
            expanded
              ? 720
              : !editable && editor.state.doc.childCount === 1 && shownHeight !== '100%'
                ? 'clamp(420px, 70dvh, 960px)'
                : shownHeight
          }
          {...(services?.excludedOrigins ? { excludedOrigins: services.excludedOrigins } : {})}
        />
      )
    ) : current.error || signedOut ? (
      <p
        className="m-0 flex min-h-32 flex-wrap items-center justify-center gap-3 bg-kb-danger-tint/40 p-4 text-sm leading-6 text-kb-danger"
        role={current.error ? 'alert' : 'status'}
      >
        {current.error ?? '登录已结束，请重新登录。'}
        {current.error && !signedOut && (
          <Button size="sm" onClick={() => setAttempt(value => value + 1)}>
            重试
          </Button>
        )}
      </p>
    ) : (
      <div
        className="flex min-h-36 flex-col items-center justify-center gap-3 bg-kb-subtle/50 p-5 text-sm text-kb-fg-muted"
        role="status"
        aria-busy="true"
      >
        <div className="w-full max-w-xs space-y-2" aria-hidden="true">
          <Skeleton className="h-3.5 w-3/4 rounded-full" />
          <Skeleton className="h-3 w-full rounded-full bg-kb-subtle" />
          <Skeleton className="h-3 w-2/3 rounded-full bg-kb-subtle" />
        </div>
        <span className="text-xs text-kb-fg-faint">正在加载 HTML…</span>
      </div>
    );
  return (
    <NodeViewWrapper
      as="figure"
      className="html-embed-block my-4 min-w-0"
      data-blockid={attrs.blockId}
      data-asset-id={attrs.assetId}
      contentEditable={false}
    >
      <ImagePresentationFrame
        gestureKey={`${attrs.blockId}:${attrs.assetId}:${owner}`}
        label="HTML"
        width={attrs.widthPercent ?? 100}
        alignment={attrs.alignment ?? 'left'}
        height={attrs.blockHeight}
        editable={editable && !expanded}
        editor={editor}
        getPos={getPos}
        onChange={layout => {
          if (!editor.isEditable) return;
          try {
            const { position, currentNode } = positionFor(attrs.assetId, attrs.blockId);
            editor.view.dispatch(
              closeHistory(editor.state.tr).setNodeMarkup(position, undefined, { ...currentNode.attrs, ...layout }),
            );
            editor.view.dispatch(closeHistory(editor.state.tr));
          } catch {
            /* Target was removed; never update another block. */
          }
        }}
      >
        {shownHeight => (
          <div
            ref={container}
            className="html-embed-card min-w-0 overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface"
          >
            {!expanded && (
              <>
                {toolbar}
                <div className="media-block-viewport">{content(shownHeight !== undefined ? '100%' : attrs.height)}</div>
              </>
            )}
            {expanded && <p className="m-0 p-4 text-sm text-kb-fg-muted">HTML 已在展开画布中显示。</p>}
            {actionError && (
              <p role="alert" className="m-0 p-3 text-sm text-kb-danger">
                {actionError}
              </p>
            )}
          </div>
        )}
      </ImagePresentationFrame>
      {expanded && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) setExpanded(false);
          }}
        >
          <DialogContent
            ref={dialog}
            aria-label={`${attrs.title} · 展开 HTML`}
            className="flex h-dvh max-h-dvh w-screen max-w-full flex-col gap-0 rounded-none border-0 p-0 [&>[data-slot=dialog-close]]:hidden"
            aria-describedby={undefined}
            onEscapeKeyDown={event => {
              if (isImeComposing(event)) event.preventDefault();
            }}
          >
            {toolbar}
            <div className="min-h-0 flex-1 overflow-auto">{content()}</div>
            <p className="m-0 p-3 text-xs leading-5 text-kb-fg-muted">暂停、重启或退出画布后，临时交互状态会重置。</p>
          </DialogContent>
        </Dialog>
      )}
      {editTarget && services && (
        <HtmlDialog
          draftKey={editTarget.initial.key}
          mode="edit"
          initial={editTarget.initial}
          assetApi={services.assetApi}
          onSubmit={replace}
          onClose={() => setEditTarget(null)}
          onPending={pending => services.onPending?.(attrs.blockId, pending)}
          {...(services.excludedOrigins ? { excludedOrigins: services.excludedOrigins } : {})}
        />
      )}
    </NodeViewWrapper>
  );
}

export function createHtmlNodeViewExtension() {
  return HtmlEmbed.extend({
    addNodeView() {
      return ReactNodeViewRenderer(HtmlNodeView);
    },
  });
}
