import { HtmlEmbed, type HtmlEmbedAttributes, parseHtmlEmbedAttributes } from '@dontskb/editor';
import {
  ArrowsOutIcon,
  CodeIcon,
  DownloadSimpleIcon,
  PauseIcon,
  PencilSimpleIcon,
  PlayIcon,
  ShieldCheckIcon,
  XIcon,
} from '@phosphor-icons/react';
import { closeHistory } from '@tiptap/pm/history';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { DialogFrame } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import type { AssetApi } from '../assets/asset-api';
import { useAssetContent } from '../assets/asset-content';
import { formatAssetSize } from '../assets/asset-node-view';
import { authSession } from '../auth/auth-client';
import { useEditorEditable } from '../editor/editability-context';
import { HtmlDialog, rememberHtmlDialogTrigger } from './html-dialog';
import type { HtmlDraft } from './html-draft-store';
import { decodeHtmlInput } from './html-input';
import { HtmlPreview } from './html-preview';
import { useHtmlServices } from './html-services';
import '../editor/blocks-fidelity.css';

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
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [inView, setInView] = useState(true);
  const [height, setHeight] = useState(String(attrs.height));
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [actionError, setActionError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const downloadUrl = useRef<string | null>(null);
  const current =
    loaded.assetId === attrs.assetId && loaded.owner === owner ? loaded : { assetId: attrs.assetId, owner };
  const ready = current.source !== undefined && current.bytes !== undefined && !signedOut;

  useEffect(() => setHeight(String(attrs.height)), [attrs.height]);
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
    dialog.current?.showModal();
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
      closeHistory(editor.state.tr).setNodeMarkup(position, undefined, { ...next, blockId: currentNode.attrs.blockId }),
    );
    editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const saveHeight = () => {
    const requested = Number(height);
    if (!Number.isFinite(requested)) {
      setHeight(String(attrs.height));
      return;
    }
    const value = Math.min(960, Math.max(280, Math.round(requested)));
    setHeight(String(value));
    if (value === attrs.height) return;
    try {
      const { position, currentNode } = positionFor(attrs.assetId, attrs.blockId);
      editor.view.dispatch(
        closeHistory(editor.state.tr).setNodeMarkup(position, undefined, { ...currentNode.attrs, height: value }),
      );
      editor.view.dispatch(closeHistory(editor.state.tr));
    } catch {
      setHeight(String(attrs.height));
    }
  };
  const download = async () => {
    if (!current.bytes || !ready) return;
    setActionError('');
    const downloadedGeneration = generation.current;
    const blob = new Blob([current.bytes], { type: 'text/html' });
    try {
      if (getPlatform().kind === 'desktop') {
        const { saveDesktopFile } = await import('../../platform/desktop');
        if (downloadedGeneration !== generation.current) return;
        await saveDesktopFile(blob, attrs.filename);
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
    <div className="html-block-toolbar flex flex-wrap items-center gap-2 border-0 border-b border-solid border-subtle bg-panel p-3">
      <div className="html-block-identity">
        <span className="html-sandbox-badge">
          <ShieldCheckIcon size={14} aria-hidden="true" />
          Sandboxed Iframe
        </span>
        <strong>{attrs.title}</strong>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="HTML 查看方式">
        <Button
          size="sm"
          className="max-sm:min-h-11"
          aria-pressed={mode === 'preview'}
          aria-label="预览"
          onClick={() => setMode('preview')}
        >
          运行预览
        </Button>
        <Button
          size="sm"
          className="max-sm:min-h-11"
          aria-pressed={mode === 'source'}
          aria-label="源码"
          onClick={() => setMode('source')}
        >
          <CodeIcon size={16} aria-hidden="true" />
          DOM 源码
        </Button>
      </div>
      <div className="html-block-actions">
        {mode === 'preview' && (
          <Button
            size="sm"
            className="max-sm:min-h-11"
            onClick={() => setPaused(value => !value)}
            disabled={!ready}
            aria-label={paused ? '重新运行预览' : '暂停预览'}
          >
            {paused ? <PlayIcon size={16} aria-hidden="true" /> : <PauseIcon size={16} aria-hidden="true" />}
            {paused ? '重新运行' : '暂停'}
          </Button>
        )}
        {mode === 'preview' && !paused && (
          <Button
            size="sm"
            className="max-sm:min-h-11"
            onClick={() => setRuntimeVersion(value => value + 1)}
            disabled={!ready}
          >
            重启预览
          </Button>
        )}
        {mode === 'source' && (
          <Button
            size="sm"
            className="max-sm:min-h-11"
            disabled={!ready}
            onClick={() => {
              if (current.source !== undefined)
                void navigator.clipboard
                  .writeText(current.source)
                  .catch(() => setActionError('复制失败，请选择源码复制。'));
            }}
          >
            复制源码
          </Button>
        )}
        <Button
          size="sm"
          className="max-sm:min-h-11"
          onClick={() => void download()}
          disabled={!ready}
          aria-label={`下载 ${attrs.filename}`}
        >
          <DownloadSimpleIcon size={16} aria-hidden="true" />
          下载
        </Button>
        {editable && services && (
          <Button
            size="sm"
            className="max-sm:min-h-11"
            onClick={event => {
              rememberHtmlDialogTrigger(event.currentTarget);
              openEditor();
            }}
            disabled={!ready}
          >
            <PencilSimpleIcon size={16} aria-hidden="true" />
            编辑 HTML
          </Button>
        )}
        <Button
          size="sm"
          className="max-sm:min-h-11"
          onClick={() => setExpanded(value => !value)}
          disabled={!ready}
          aria-label={expanded ? '关闭展开 HTML' : '展开 HTML'}
        >
          {expanded ? <XIcon size={16} aria-hidden="true" /> : <ArrowsOutIcon size={16} aria-hidden="true" />}
          {expanded ? '收起' : '展开'}
        </Button>
      </div>
    </div>
  );
  const content =
    ready && current.source !== undefined ? (
      mode === 'source' ? (
        <Textarea
          readOnly
          aria-label="HTML 源码"
          spellCheck={false}
          className="box-border block min-h-70 w-full resize-y border-0 bg-surface p-4 font-mono text-base leading-6 text-foreground focus-visible:outline-2 focus-visible:outline-focus sm:text-sm"
          style={{ height: expanded ? '100%' : attrs.height }}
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
              : !editable && editor.state.doc.childCount === 1
                ? 'clamp(420px, 70dvh, 960px)'
                : attrs.height
          }
          {...(services?.excludedOrigins ? { excludedOrigins: services.excludedOrigins } : {})}
        />
      )
    ) : (
      <p className="m-0 p-4 text-sm leading-6 text-muted" role={current.error ? 'alert' : 'status'}>
        {current.error ?? (signedOut ? '登录已结束，请重新登录。' : '正在加载 HTML…')}
        {current.error && !signedOut && (
          <Button size="sm" onClick={() => setAttempt(value => value + 1)}>
            重试
          </Button>
        )}
      </p>
    );
  return (
    <NodeViewWrapper
      as="figure"
      className="html-embed-block my-4 min-w-0 overflow-hidden rounded-xl border border-solid border-subtle bg-panel"
      data-blockid={attrs.blockId}
      data-asset-id={attrs.assetId}
      contentEditable={false}
    >
      <div ref={container}>
        {!expanded && (
          <>
            {toolbar}
            {content}
          </>
        )}
        {expanded && <p className="m-0 p-4 text-sm text-muted">HTML 已在展开画布中显示。</p>}
        {actionError && (
          <p role="alert" className="m-0 p-3 text-sm text-danger">
            {actionError}
          </p>
        )}
        <figcaption className="html-block-footer flex flex-wrap items-center gap-3 border-0 border-t border-solid border-subtle px-3 py-2 text-xs leading-5 text-muted">
          <span className="html-sandbox-policy">
            allow-scripts · 隔离同源访问 · {attrs.externalResources ? '允许经策略检查的外部资源' : '禁用外部网络资源'}
          </span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {attrs.caption || attrs.filename} · {formatAssetSize(attrs.size)}
          </span>
          {editable && (
            <label className="flex items-center gap-2">
              高度
              <Input
                aria-label="HTML 高度"
                type="number"
                min={280}
                max={960}
                step={20}
                className="w-24 text-base"
                value={height}
                onChange={event => setHeight(event.currentTarget.value)}
                onBlur={saveHeight}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
          )}
        </figcaption>
      </div>
      {expanded &&
        createPortal(
          <DialogFrame
            ref={dialog}
            aria-label={`${attrs.title} · 展开 HTML`}
            className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-full border-0 bg-surface p-0 text-foreground open:flex open:flex-col"
            onCancel={event => {
              event.preventDefault();
              setExpanded(false);
            }}
          >
            {toolbar}
            <div className="min-h-0 flex-1 overflow-auto">{content}</div>
            <p className="m-0 p-3 text-xs leading-5 text-muted">暂停、重启或退出画布后，临时交互状态会重置。</p>
          </DialogFrame>,
          document.body,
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
