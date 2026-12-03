import { Spinner } from '@dontskb/ui/kit/spinner';
import { buildDiagramReplacement, Diagram } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent } from '@dontskb/ui/kit/dialog';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { closeHistory } from '@tiptap/pm/history';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Pencil, Workflow, X } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { type AssetApi, type AssetMetadata, createAssetApi } from '../assets/asset-api';
import { useAssetContent, useProtectedImage } from '../assets/asset-content';
import { ImagePresentationFrame } from '../assets/image-controls';
import { useEditorEditable } from '../editor/editability-context';
import { ZoomableImage } from '../media/image-viewer';
import {
  DIAGRAM_EMBED_URL,
  diagramMessage,
  diagramPng,
  validateDiagramXml,
} from '@dontskb/editor/browser/diagram-protocol';
import '../editor/editor-content.css';

export const DiagramServicesContext = createContext<{
  assetApi?: AssetApi;
  onPending: (blockId: string, pending: boolean) => void;
  embedUrl?: string;
}>({ onPending: () => {} });
export const DiagramServicesProvider = DiagramServicesContext.Provider;
const EMPTY = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
function Preview({
  assetId,
  title,
  onSelect,
}: {
  assetId: string;
  title: string;
  onSelect?: (() => void) | undefined;
}) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <ZoomableImage
      onSelect={onSelect}
      lightboxFrame="paper"
      key={image.version}
      src={image.url}
      alt={title}
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  ) : image.error ? (
    <p
      className="block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 rounded-lg border border-dashed border-kb-danger bg-kb-danger-tint p-4 text-sm text-kb-danger wrap-anywhere"
      role="alert"
    >
      {image.error}
      <Button size="sm" type="button" onClick={image.retry}>
        重试
      </Button>
    </p>
  ) : (
    <div
      className="block-feedback flex min-h-36 flex-col items-center justify-center gap-3 m-0 rounded-lg border border-kb-line bg-kb-subtle/50 p-5 text-sm text-kb-fg-muted"
      role="status"
      aria-busy="true"
    >
      <div className="flex items-center gap-3" aria-hidden="true">
        <Skeleton className="h-9 w-24 rounded-lg" />
        <Skeleton className="h-0.5 w-6 rounded-full bg-kb-control" />
        <Skeleton className="h-9 w-28 rounded-lg bg-kb-subtle" />
      </div>
      <span className="text-xs text-kb-fg-faint">正在加载图表…</span>
    </div>
  );
}
function DiagramNodeView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
  const editable = useEditorEditable(editor);
  const [open, setOpen] = useState(false);
  const attrs = node.attrs as {
    blockId: string;
    title: string;
    sourceAssetId: string | null;
    previewAssetId: string | null;
    widthPercent?: number;
    alignment?: 'left' | 'center' | 'right';
    blockHeight?: number | null;
  };
  return (
    <NodeViewWrapper className="diagram-block my-4 min-w-0" data-blockid={attrs.blockId} contentEditable={false}>
      <ImagePresentationFrame
        gestureKey={`${node.attrs.blockId}:${node.attrs.sourceAssetId}:${node.attrs.previewAssetId}`}
        editor={editor}
        getPos={getPos}
        actions={
          editable && (
            <Button size="sm" variant="secondary" type="button" onClick={() => setOpen(true)}>
              <Pencil size={16} aria-hidden="true" />
              编辑图表
            </Button>
          )
        }
        label="图表"
        width={attrs.widthPercent ?? 100}
        alignment={attrs.alignment ?? 'left'}
        height={attrs.blockHeight}
        editable={editable}
        onChange={values => {
          editor.view.dispatch(closeHistory(editor.state.tr));
          updateAttributes(values);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}
      >
        <div className="diagram-block-toolbar flex items-center justify-between gap-1 border-b border-kb-line bg-kb-sidebar px-2.5 py-1.5 font-kb-ui text-xs text-kb-fg-muted">
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <Workflow size={16} className="text-kb-primary shrink-0" aria-hidden="true" />
            <strong className="truncate text-[12.5px] font-medium text-kb-fg">{attrs.title || 'Draw.io 图表'}</strong>
          </span>
          {editable && (
            <Button
              size="sm"
              className="diagram-edit-trigger min-h-7 px-2 py-1"
              variant="secondary"
              type="button"
              aria-label={attrs.sourceAssetId ? '在内嵌画板中编辑' : '创建图表'}
              onClick={() => setOpen(true)}
            >
              <Pencil size={16} aria-hidden="true" />
              <span>{attrs.sourceAssetId ? '编辑' : '创建'}</span>
            </Button>
          )}
        </div>
        <div
          className="diagram-block-canvas media-block-viewport relative"
          onDoubleClick={editable ? () => setOpen(true) : undefined}
        >
          {attrs.previewAssetId ? (
            <Preview
              assetId={attrs.previewAssetId}
              title={attrs.title}
              onSelect={
                editable
                  ? () => {
                      const pos = getPos();
                      if (typeof pos === 'number') editor.chain().focus().setNodeSelection(pos).run();
                    }
                  : undefined
              }
            />
          ) : (
            <div className="grid min-h-44 justify-items-center content-center gap-2.5 rounded-kb-card border border-dashed border-kb-control bg-kb-surface/90 p-6 text-[13px] text-kb-fg-muted">
              <span className="grid size-11 place-items-center rounded-xl bg-kb-tint text-kb-tint-fg">
                <Workflow size={22} aria-hidden="true" />
              </span>
              <p className="m-0 font-medium text-kb-fg">尚未创建图表</p>
              {editable && (
                <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
                  创建图表
                </Button>
              )}
            </div>
          )}
        </div>
      </ImagePresentationFrame>
      {open && (
        <DiagramDialog
          blockId={attrs.blockId}
          sourceAssetId={attrs.sourceAssetId}
          onClose={() => setOpen(false)}
          onSave={(_values, prepared) => {
            if (editor.isDestroyed || !editor.isEditable) return;
            const position = getPos();
            if (typeof position !== 'number') return;
            const current = editor.state.doc.nodeAt(position);
            if (!current || current.type.name !== 'diagram' || current.attrs.blockId !== attrs.blockId) return;
            const operation = buildDiagramReplacement(current.toJSON(), prepared.source, prepared.preview);
            if (operation.type !== 'updateBlockAttributes') return;
            editor.view.dispatch(
              closeHistory(editor.state.tr).setNodeMarkup(position, undefined, {
                ...current.attrs,
                ...operation.attributes,
              }),
            );
            editor.view.dispatch(closeHistory(editor.state.tr));
            setOpen(false);
          }}
        />
      )}
    </NodeViewWrapper>
  );
}
export function createDiagramNodeViewExtension() {
  return Diagram.extend({
    addNodeView() {
      return ReactNodeViewRenderer(DiagramNodeView);
    },
  });
}
export function DiagramDialog({
  blockId,
  sourceAssetId,
  onClose,
  onSave,
}: {
  blockId: string;
  sourceAssetId: string | null;
  onClose: () => void;
  onSave: (
    attrs: { sourceAssetId: string; previewAssetId: string },
    prepared: { source: AssetMetadata; preview: AssetMetadata },
  ) => void;
}) {
  const services = useContext(DiagramServicesContext);
  const apiClient = useBackendClient();
  const api = useMemo(() => services.assetApi ?? createAssetApi(apiClient), [services.assetApi, apiClient]);
  const assets = useAssetContent();
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const phase = useRef('loading');
  const xml = useRef(EMPTY);
  const payload = useRef<{ xml: string; png: File } | null>(null);
  const preparedSource = useRef<{ xml: string; asset: Awaited<ReturnType<AssetApi['upload']>> } | null>(null);
  const active = useRef<AbortController | null>(null);
  const dirty = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const callbacks = useRef({ onSave, onClose, onPending: services.onPending });
  callbacks.current = { onSave, onClose, onPending: services.onPending };
  const url = services.embedUrl ?? DIAGRAM_EMBED_URL;
  const origin = new URL(url).origin;
  const confirmDiscard = () =>
    confirmAction('图表有未保存的修改，确定放弃吗？', {
      title: '图表修改尚未保存',
      confirmLabel: '仍然离开',
      cancelLabel: '继续编辑图表',
      signal: active.current?.signal,
    });
  const close = async () => {
    if ((dirty.current || phase.current === 'ready') && !(await confirmDiscard())) return;
    active.current?.abort();
    onClose();
  };
  useEffect(() => {
    const previous = document.activeElement;
    callbacks.current.onPending(blockId, true);
    return () => {
      active.current?.abort();
      callbacks.current.onPending(blockId, false);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [blockId]);
  useEffect(
    () =>
      assets.subscribe(event => {
        if (event === 'signed-out') {
          active.current?.abort();
          payload.current = null;
          preparedSource.current = null;
          xml.current = EMPTY;
          dirty.current = false;
          callbacks.current.onClose();
        }
      }),
    [assets],
  );
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    const send = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), origin);
    const timeout = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        phase.current = 'error';
        setBusy(false);
        setError('图表编辑器响应超时，请重试。');
      }, 30000);
    };
    const upload = async () => {
      if (!payload.current) return;
      phase.current = 'uploading';
      setBusy(true);
      setError('');
      clearTimeout(timer);
      try {
        const snapshot = payload.current;
        const source =
          preparedSource.current?.xml === snapshot.xml
            ? preparedSource.current.asset
            : await api.upload(new File([snapshot.xml], 'diagram.drawio', { type: 'text/plain' }), controller.signal);
        controller.signal.throwIfAborted();
        preparedSource.current = { xml: snapshot.xml, asset: source };
        const preview = await api.upload(snapshot.png, controller.signal);
        controller.signal.throwIfAborted();
        callbacks.current.onSave({ sourceAssetId: source.id, previewAssetId: preview.id }, { source, preview });
        dirty.current = false;
        callbacks.current.onPending(blockId, false);
      } catch {
        if (!controller.signal.aborted) {
          phase.current = 'error';
          setBusy(false);
          setError('图表保存失败，原图保持不变。可重试保存。');
        }
      }
    };
    const updateXml = (value: unknown) => {
      const next = validateDiagramXml(value);
      if (next !== xml.current) {
        payload.current = null;
        preparedSource.current = null;
      }
      xml.current = next;
    };
    const listener = (event: MessageEvent) => {
      const message = diagramMessage(event, frame.current?.contentWindow, origin);
      if (!message) return;
      try {
        if (message.event === 'exit' && phase.current === 'ready') {
          if (!(dirty.current || message.modified === true)) callbacks.current.onClose();
          else
            void confirmDiscard().then(accepted => {
              if (accepted && !controller.signal.aborted) callbacks.current.onClose();
            });
        } else if (message.event === 'init' && phase.current === 'waiting') {
          phase.current = 'ready';
          clearTimeout(timer);
          send({ action: 'load', xml: xml.current, autosave: 1 });
        } else if (message.event === 'autosave' && ['ready', 'error'].includes(phase.current)) {
          updateXml(message.xml);
          phase.current = 'ready';
          setError('');
          dirty.current = true;
          callbacks.current.onPending(blockId, true);
        } else if (message.event === 'save' && ['ready', 'error'].includes(phase.current)) {
          updateXml(message.xml);
          phase.current = 'ready';
          setError('');
          dirty.current = true;
          callbacks.current.onPending(blockId, true);
          phase.current = 'exporting';
          setBusy(true);
          send({ action: 'export', format: 'png', xml: xml.current });
          timeout();
        } else if (message.event === 'export' && phase.current === 'exporting') {
          payload.current = { xml: xml.current, png: diagramPng(message.data) };
          void upload();
        }
      } catch (problem) {
        phase.current = 'error';
        clearTimeout(timer);
        setBusy(false);
        setError(problem instanceof Error ? problem.message : '图表数据无效。');
      }
    };
    window.addEventListener('message', listener);
    const load = async () => {
      setError('');
      phase.current = 'loading';
      if (payload.current) {
        await upload();
        return;
      }
      try {
        if (sourceAssetId && !dirty.current) {
          const resource = await assets.load(sourceAssetId, controller.signal);
          try {
            const response = await fetch(resource.url, { signal: controller.signal, credentials: 'omit' });
            xml.current = validateDiagramXml(await response.text());
          } finally {
            resource.release();
          }
        }
        controller.signal.throwIfAborted();
        phase.current = 'waiting';
        if (frame.current) frame.current.src = url;
        timeout();
      } catch {
        if (!controller.signal.aborted) {
          phase.current = 'error';
          setError('无法加载图表源文件，请重试。');
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('message', listener);
    };
  }, [attempt, api, assets, blockId, sourceAssetId, origin, url]);
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) void close();
      }}
    >
      <DialogContent
        ref={dialog}
        className="diagram-dialog flex h-dvh max-h-dvh w-screen max-w-full flex-col gap-0 rounded-none border-0 p-0 [&>[data-slot=dialog-close]]:hidden"
        aria-label="图表编辑器"
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) {
            event.preventDefault();
            return;
          }
          const confirmation = document.querySelector<HTMLDialogElement>('dialog.brand-confirm[open]');
          if (confirmation) {
            // Radix listens on document before the native top-layer cancel action.
            event.preventDefault();
            confirmation.dispatchEvent(new Event('cancel', { cancelable: true }));
          }
        }}
        onInteractOutside={event => event.preventDefault()}
      >
        <header className="flex shrink-0 flex-wrap items-center gap-3 border-0 border-b border-solid border-kb-line dark:border-kb-line-strong bg-kb-sidebar px-4 py-3 pt-[max(12px,env(safe-area-inset-top))]">
          <Workflow size={20} className="text-kb-primary" aria-hidden="true" />
          <strong className="text-sm font-semibold">{'图表编辑器'}</strong>
          <span className="min-w-0 flex-1 text-xs leading-5 text-kb-fg-muted" role="status" aria-live="polite">
            {busy && <Spinner className="me-1.5 align-middle" />}
            {busy ? '正在保存…' : '在画布中编辑，完成后点击保存并退出'}
          </span>
          <Button variant="ghost" type="button" onClick={close}>
            <X size={18} aria-hidden="true" />
            关闭
          </Button>
        </header>
        {error && (
          <p
            className="m-0 flex flex-wrap items-center gap-3 border-0 border-b border-solid border-kb-danger/30 bg-kb-danger-tint px-4 py-3 text-sm leading-6 text-kb-danger"
            role="alert"
          >
            <span className="min-w-0 flex-1">{error}</span>
            <Button size="sm" type="button" onClick={() => setAttempt(value => value + 1)}>
              重试
            </Button>
          </p>
        )}
        <iframe
          className="min-h-0 w-full flex-1 border-0 bg-kb-paper"
          ref={frame}
          src={url}
          title="Draw.io 图表画布"
          sandbox="allow-scripts allow-same-origin allow-downloads"
          referrerPolicy="no-referrer"
        />
      </DialogContent>
    </Dialog>
  );
}
