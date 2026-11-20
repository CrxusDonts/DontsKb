import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { ArrowUp, FileCode2, FileText, Inbox, Paperclip, Plus, Square, TextQuote, X } from 'lucide-react';
import { type ClipboardEvent, type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { AssetApi } from '../../assets/asset-api';
import { AssetUploadController, type AssetUploadSnapshot } from '../../assets/asset-upload-controller';
import type { CodeArtifact, CodeArtifactApi, ExecutionInputs } from '../code/code-artifact-api';
import { CodeArtifactPicker } from '../code/code-artifact-picker';
import type { AgentDocumentWorkflow } from '../conversation/agent-selection';
import { type AgentModelChoice, AgentModelControl } from './agent-model-control';
import { type Attachment, AttachmentPicker, type SearchAttachments } from './attachment-picker';
import { ComposerDropOverlay, ComposerFileChips, type ComposerInputAsset } from './file-upload-bar';

export interface SendOptions {
  workflow?: AgentDocumentWorkflow | undefined;
  executionInputs?: ExecutionInputs | undefined;
  expectedSelectionRevision?: number | undefined;
  captures?: Attachment[] | undefined;
  contexts?: Attachment[] | undefined;
  steer?: { id: string; goalRevision: number } | undefined;
}
interface Selection {
  id: string;
  text: string;
  documentId: string;
}
interface Draft {
  text: string;
  codeTitle?: string | undefined;
  operationId?: string | undefined;
  options?: SendOptions | undefined;
  sendMode?: 'queue' | 'steer';
  selection?: Selection | undefined;
  inputAssets?: ComposerInputAsset[] | undefined;
}
function mergeExecutionInputs(
  current: ExecutionInputs | undefined,
  patch: Partial<ExecutionInputs>,
): ExecutionInputs | undefined {
  const next: ExecutionInputs = { ...current, ...patch };
  if (!next.inputAssetIds?.length) delete next.inputAssetIds;
  if (!next.reuse) delete next.reuse;
  return next.inputAssetIds?.length || next.reuse ? next : undefined;
}
function readDraft(key: string): Draft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      typeof value === 'object' &&
      value !== null &&
      'text' in value &&
      typeof value.text === 'string' &&
      value.text.length <= 18000 &&
      (!('operationId' in value) || typeof value.operationId === 'string')
    )
      return value as Draft;
  } catch {
    /* Preserve unreadable records until an explicit user edit. */
  }
  return { text: '' };
}
export function AgentComposer({
  scope,
  running,
  available,
  busy,
  onSend,
  activeTask,
  onSearch,
  onSearchCaptures,
  currentDocument,
  currentCapture,
  initialCaptures,
  modelName,
  modelChoice,
  selectionRevision,
  onStop,
  starter,
  onStarterConsumed,
  codeApi,
  assetApi,
  maxInputAssets = 5,
  maxFileBytes = 6 * 1024 * 1024,
}: {
  codeApi?: CodeArtifactApi | undefined;
  assetApi?: AssetApi | undefined;
  maxInputAssets?: number | undefined;
  maxFileBytes?: number | undefined;
  scope: string;
  running: boolean;
  available: boolean;
  busy: boolean;
  onSend: (operationId: string, goal: string, options?: SendOptions) => Promise<boolean | 'rejected'>;
  activeTask?: { id: string; goalRevision: number } | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  initialCaptures?: Attachment[] | undefined;
  modelName?: string | undefined;
  selectionRevision?: number | undefined;
  modelChoice?: AgentModelChoice | undefined;
  onStop?: (() => void) | undefined;
  starter?:
    | {
        id: string;
        text: string;
        append?: boolean;
        reuse?: CodeArtifact | undefined;
        selection?: boolean;
        document?: Attachment | undefined;
        captures?: Attachment[] | undefined;
        workflow?: AgentDocumentWorkflow | undefined;
        autoSend?: boolean | undefined;
      }
    | undefined;
  onStarterConsumed?: (() => void) | undefined;
}) {
  const key = `dontskb:personal-agent-draft:v2:${scope}`;
  const [draft, setDraft] = useState<Draft>(() => readDraft(key));
  const [adjustmentTooLong, setAdjustmentTooLong] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const composing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const consumedStarter = useRef<string | undefined>(undefined);
  const autoSendStarter = useRef<{ text: string; workflow: AgentDocumentWorkflow } | null>(null);
  const [codePicker, setCodePicker] = useState(false);
  const [picker, setPicker] = useState<'page' | 'capture' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const uploadController = useMemo(
    () => (assetApi ? new AssetUploadController(assetApi) : null),
    [assetApi],
  );
  const [pendingUploads, setPendingUploads] = useState<readonly AssetUploadSnapshot[]>([]);
  useEffect(() => {
    if (!uploadController) {
      setPendingUploads([]);
      return;
    }
    setPendingUploads(uploadController.all());
    const unsubscribe = uploadController.subscribe(() => setPendingUploads(uploadController.all()));
    return () => {
      unsubscribe();
      uploadController.dispose();
    };
  }, [uploadController]);
  const frozenInput = !!draft.operationId || sending;
  const contexts = draft.options?.contexts ?? [];
  const captures = draft.options?.captures ?? [];
  const inputAssets = draft.inputAssets ?? [];
  const full = contexts.length + captures.length >= 5;
  const filesFull = inputAssets.length + pendingUploads.length >= maxInputAssets;
  const sendMode = draft.sendMode ?? (draft.options?.steer ? 'steer' : 'queue');
  const steering = !!activeTask && sendMode === 'steer';
  const executionInputs = draft.options?.executionInputs;
  const workflow = draft.options?.workflow;
  const hasPendingUploads = pendingUploads.length > 0;
  const incompatibleAttachments =
    !draft.operationId && steering && (contexts.length + captures.length + inputAssets.length > 0 || !!executionInputs);
  function chooseCode(artifact: CodeArtifact) {
    if (frozenInput) return;
    persist({
      ...draft,
      codeTitle: `${artifact.title} · v${artifact.version}`,
      options: {
        ...draft.options,
        executionInputs: mergeExecutionInputs(draft.options?.executionInputs, {
          reuse: { artifactId: artifact.artifactId, version: artifact.version },
        }),
      },
    });
    setCodePicker(false);
    input.current?.focus({ preventScroll: true });
  }
  function removeUploadedFile(id: string) {
    if (frozenInput) return;
    const latest = draftRef.current;
    const nextAssets = (latest.inputAssets ?? []).filter(item => item.id !== id);
    const nextIds = nextAssets.map(item => item.id);
    persist({
      ...latest,
      inputAssets: nextAssets,
      options: {
        ...latest.options,
        executionInputs: mergeExecutionInputs(latest.options?.executionInputs, {
          inputAssetIds: nextIds,
        }),
      },
    });
  }
  function startFileUploads(fileList: FileList | File[]) {
    if (!uploadController || frozenInput || steering || !!workflow) return;
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setUploadError(null);
    const existingCount = (draftRef.current.inputAssets ?? []).length + uploadController.all().length;
    let remaining = maxInputAssets - existingCount;
    const errors: string[] = [];

    for (const file of incoming) {
      if (remaining <= 0) {
        errors.push(`单次任务最多附加 ${maxInputAssets} 个本地文件。`);
        break;
      }
      if (file.size <= 0) {
        errors.push(`「${file.name}」为空文件，无法上传。`);
        continue;
      }
      if (file.size > maxFileBytes) {
        const limitMb = Math.round((maxFileBytes / (1024 * 1024)) * 10) / 10;
        errors.push(`「${file.name}」超过 ${limitMb} MB 上限。`);
        continue;
      }
      remaining--;
      const kind = file.type.startsWith('image/') ? 'image' : 'attachment';
      uploadController.start(file, kind, (_uploadId, asset) => {
        const latest = draftRef.current;
        if (latest.operationId) return;
        const currentAssets = latest.inputAssets ?? [];
        if (currentAssets.some(item => item.id === asset.id)) return;
        const nextAssets: ComposerInputAsset[] = [
          ...currentAssets,
          {
            id: asset.id,
            fileName: asset.filename,
            contentType: asset.mimeType,
            size: asset.size,
            sha256: asset.sha256,
          },
        ];
        const nextDraft: Draft = {
          ...latest,
          inputAssets: nextAssets,
          options: {
            ...latest.options,
            executionInputs: mergeExecutionInputs(latest.options?.executionInputs, {
              inputAssetIds: nextAssets.map(item => item.id),
            }),
          },
        };
        draftRef.current = nextDraft;
        persist(nextDraft);
      });
    }
    if (errors.length) setUploadError(errors[0]!);
  }
  function handleDragEnter(event: DragEvent<HTMLFormElement>) {
    if (!uploadController || frozenInput || steering || !!workflow) return;
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepth.current++;
    setDragging(true);
  }
  function handleDragOver(event: DragEvent<HTMLFormElement>) {
    if (!uploadController || frozenInput || steering || !!workflow) return;
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
  function handleDragLeave(event: DragEvent<HTMLFormElement>) {
    if (!dragDepth.current) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }
  function extractClipboardFiles(data: DataTransfer | null | undefined): File[] {
    if (!data) return [];
    if (data.files?.length) return Array.from(data.files);
    const fromItems: File[] = [];
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) fromItems.push(file);
      }
    }
    return fromItems;
  }
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractClipboardFiles(event.clipboardData);
    if (!files.length) return;
    if (!uploadController || frozenInput || steering || !!workflow) return;
    event.preventDefault();
    startFileUploads(files);
  }
  function handleDrop(event: DragEvent<HTMLFormElement>) {
    dragDepth.current = 0;
    setDragging(false);
    if (!uploadController || frozenInput || steering || !!workflow) return;
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    startFileUploads(event.dataTransfer.files);
  }
  function persist(next: Draft) {
    autoSendStarter.current = null;
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }
  const appliedInitialCaptures = useRef<string | null>(null);
  const initialCapturesKey = initialCaptures?.length ? initialCaptures.map(item => item.id).join(',') : '';
  useEffect(() => {
    if (!initialCaptures?.length || !initialCapturesKey) return;
    if (appliedInitialCaptures.current === `${scope}:${initialCapturesKey}`) return;
    const latest = draftRef.current;
    if (
      latest.operationId ||
      latest.text ||
      (latest.options?.captures?.length ?? 0) > 0 ||
      (latest.options?.contexts?.length ?? 0) > 0 ||
      latest.options?.workflow
    )
      return;
    appliedInitialCaptures.current = `${scope}:${initialCapturesKey}`;
    persist({
      ...latest,
      options: {
        ...latest.options,
        captures: initialCaptures.slice(0, 5),
      },
    });
  }, [scope, initialCapturesKey]);
  useEffect(() => {
    if (!starter || consumedStarter.current === starter.id || frozenInput || storageError) return;
    if (starter.workflow) {
      if (
        contexts.length ||
        captures.length ||
        inputAssets.length ||
        hasPendingUploads ||
        executionInputs ||
        draft.selection
      ) {
        setSelectionError(true);
        return;
      }
      if (
        !persist({
          ...draft,
          text: draft.text || starter.text,
          sendMode: 'queue',
          options: { workflow: starter.workflow },
        })
      )
        return;
      if ((!draft.text || draft.text === starter.text) && starter.autoSend) {
        autoSendStarter.current = { text: starter.text, workflow: starter.workflow };
      }
      setSelectionError(false);
      input.current?.focus({ preventScroll: true });
    } else if (starter.selection) {
      const source = starter.document ?? currentDocument;
      if (!source) return;
      const attached = contexts.some(item => item.id === source.id);
      if (!attached && full) {
        setSelectionError(true);
        return;
      }
      if (
        !persist({
          ...draft,
          selection: { id: starter.id, text: starter.text, documentId: source.id },
          options: {
            ...draft.options,
            contexts: attached ? contexts : [...contexts, { id: source.id, title: source.title }],
          },
        })
      )
        return;
      setSelectionError(false);
      input.current?.focus({ preventScroll: true });
    } else if (!draft.text || starter.append) {
      const text = starter.append && draft.text ? `${draft.text}\n\n${starter.text}` : starter.text;
      if (text.length > 18000) {
        consumedStarter.current = starter.id;
        onStarterConsumed?.();
        setAdjustmentTooLong(true);
        return;
      }
      setAdjustmentTooLong(false);
      if (
        !persist({
          ...draft,
          text,
          ...(starter.reuse
            ? {
                codeTitle: `${starter.reuse.title} · v${starter.reuse.version}`,
                sendMode: 'queue' as const,
                options: {
                  ...draft.options,
                  steer: undefined,
                  executionInputs: mergeExecutionInputs(draft.options?.executionInputs, {
                    reuse: { artifactId: starter.reuse.artifactId, version: starter.reuse.version },
                  }),
                },
              }
            : starter.captures?.length
              ? {
                  options: {
                    ...draft.options,
                    captures: starter.captures.slice(0, 5),
                  },
                }
              : {}),
        })
      )
        return;
      input.current?.focus({ preventScroll: true });
    }
    consumedStarter.current = starter.id;
    onStarterConsumed?.();
  }, [starter?.id, frozenInput, full, currentDocument?.id, draft.options, draft.text, storageError]);
  // field-sizing grows in modern browsers; this also handles Safari before field-sizing support.
  useEffect(() => {
    if (!input.current) return;
    input.current.style.height = 'auto';
    input.current.style.height = `${Math.min(input.current.scrollHeight, 8 * 22 + 8)}px`;
  }, [draft.text]);
  function add(kind: 'page' | 'capture', item: Attachment) {
    if (frozenInput || full) return;
    const field = kind === 'page' ? 'contexts' : 'captures';
    const items = draft.options?.[field] ?? [];
    if (!items.some(value => value.id === item.id))
      persist({ ...draft, options: { ...draft.options, [field]: [...items, item] } });
    setPicker(null);
    input.current?.focus({ preventScroll: true });
  }
  async function send() {
    if (
      sendingNow.current ||
      busy ||
      !available ||
      !draft.text.trim() ||
      incompatibleAttachments ||
      hasPendingUploads
    )
      return;
    const options = draft.operationId
      ? draft.options
      : {
          ...draft.options,
          steer: steering ? activeTask : undefined,
          expectedSelectionRevision: steering ? undefined : selectionRevision,
        };
    const frozen = {
      ...draft,
      options: options && Object.values(options).some(value => value !== undefined) ? options : undefined,
      sendMode,
      operationId: draft.operationId ?? crypto.randomUUID(),
    };
    if (!persist(frozen)) return;
    sendingNow.current = true;
    setSending(true);
    const goal = frozen.selection
      ? `${frozen.selection.text
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => `> ${line}`)
          .join('\n')}\n\n${frozen.text}`
      : frozen.text;
    try {
      const outcome = frozen.options
        ? await onSend(frozen.operationId, goal, frozen.options)
        : await onSend(frozen.operationId, goal);
      const current = readDraft(key);
      if (JSON.stringify(current) !== JSON.stringify(frozen)) {
        setDraft(current);
        return;
      }
      if (outcome === 'rejected') persist({ ...frozen, operationId: undefined });
      if (outcome === true) persist({ text: '', sendMode, inputAssets: [], options: { contexts: [], captures: [] } });
    } catch {
      /* Unknown result keeps the exact operation and frozen input for replay. */
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  }
  const sendLabel = draft.operationId ? '核实并重试' : steering ? '发送引导' : running ? '排队发送' : '发送';
  const sendDisabled =
    sending ||
    busy ||
    !available ||
    !draft.text.trim() ||
    storageError ||
    incompatibleAttachments ||
    hasPendingUploads;
  useEffect(() => {
    if (
      !autoSendStarter.current ||
      !available ||
      busy ||
      sending ||
      storageError ||
      !draft.text.trim() ||
      draft.operationId
    )
      return;
    const initial = autoSendStarter.current;
    autoSendStarter.current = null;
    if (draft.text !== initial.text || workflow !== initial.workflow) return;
    input.current?.form?.requestSubmit();
  }, [available, busy, sending, storageError, draft.text, draft.operationId, draft.options, selectionRevision]);
  function chip(item: Attachment, kind: 'page' | 'capture') {
    const Icon = kind === 'page' ? FileText : Inbox;
    return (
      <span
        key={`${kind}:${item.id}`}
        className="inline-flex max-w-full items-center gap-1.5 rounded-kb-control border border-kb-line bg-kb-subtle py-0.5 pl-2 text-xs"
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <a
          className="truncate text-kb-fg hover:underline"
          href={`/${kind === 'page' ? 'documents' : 'captures'}/${encodeURIComponent(item.id)}`}
          aria-label={`查看当前${kind === 'page' ? '文章' : '收集项'} ${item.title}`}
        >
          {item.title}
        </a>
        <Tooltip content="移除附件">
          <IconButton
            size="sm"
            label={`${kind === 'page' ? '移除上下文' : '移除卡片'} ${item.title}`}
            icon={<X aria-hidden />}
            disabled={frozenInput}
            onClick={() =>
              persist({
                ...draft,
                selection: kind === 'page' && draft.selection?.documentId === item.id ? undefined : draft.selection,
                options: {
                  ...draft.options,
                  [kind === 'page' ? 'contexts' : 'captures']: (kind === 'page' ? contexts : captures).filter(
                    value => value.id !== item.id,
                  ),
                },
              })
            }
          />
        </Tooltip>
      </span>
    );
  }
  return (
    <TooltipProvider>
      <form
        className="@container shrink-0 px-3 pb-3 pt-2 font-kb-ui text-kb-fg"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onSubmit={event => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          ref={fileInput}
          type="file"
          multiple
          aria-label="选择本地文件"
          className="hidden"
          onChange={event => {
            if (event.target.files?.length) startFileUploads(event.target.files);
            event.target.value = '';
          }}
        />
        <div className="relative rounded-kb-card border border-kb-line bg-kb-surface px-3 pt-2.5 pb-2 shadow-kb-card focus-within:border-kb-primary focus-within:ring-[3px] focus-within:ring-kb-ring">
          <ComposerDropOverlay visible={dragging} />
          {(contexts.length > 0 ||
            captures.length > 0 ||
            inputAssets.length > 0 ||
            pendingUploads.length > 0 ||
            draft.selection) && (
            <div aria-label="已附加上下文" className="mb-1.5 flex flex-wrap gap-1.5">
              {contexts.map(item => chip(item, 'page'))}
              {draft.selection && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-kb-control border border-kb-line bg-kb-subtle py-0.5 pl-2 text-xs">
                  <TextQuote aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">
                    选区 · {Array.from(draft.selection.text).slice(0, 40).join('')}
                    {Array.from(draft.selection.text).length > 40 ? '…' : ''}
                  </span>
                  <Tooltip content="移除选区">
                    <IconButton
                      size="sm"
                      label="移除选区"
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() => persist({ ...draft, selection: undefined })}
                    />
                  </Tooltip>
                </span>
              )}
              {captures.map(item => chip(item, 'capture'))}
              <ComposerFileChips
                uploaded={inputAssets}
                pending={pendingUploads}
                disabled={frozenInput}
                onRemoveUploaded={removeUploadedFile}
                onRetryPending={id => uploadController?.retry(id)}
                onRemovePending={id => uploadController?.remove(id)}
              />
            </div>
          )}
          <Textarea
            ref={input}
            aria-label="给 Agent 发送消息"
            rows={1}
            maxLength={18000}
            value={draft.text}
            readOnly={frozenInput}
            className="min-h-9 max-h-[192px] resize-none overflow-y-auto rounded-none border-0 bg-transparent px-0.5 py-1 text-sm leading-6 focus-visible:ring-0 pointer-coarse:min-h-11"
            placeholder={
              workflow?.type === 'replace_article_diagram'
                ? '描述你想怎样修改这张图…'
                : steering
                  ? '补充当前任务的要求…'
                  : running
                    ? '当前任务结束后，再处理这个问题…'
                    : '给 Agent 发送消息…'
            }
            onPaste={handlePaste}
            onChange={event => {
              persist({ ...draft, text: event.target.value });
              setAdjustmentTooLong(false);
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !isImeComposing(event) && !composing.current) {
                event.preventDefault();
                void send();
              }
            }}
          />
          {executionInputs?.reuse && (
            <div className="mb-2 flex items-center gap-2 rounded-kb-control bg-kb-subtle px-2 py-1 text-xs text-kb-fg-muted">
              <span className="min-w-0 flex-1 truncate">
                代码：{draft.codeTitle ?? `固定版本 v${executionInputs.reuse.version}`}
              </span>
              <IconButton
                size="sm"
                label="移除代码作品"
                icon={<X aria-hidden />}
                disabled={frozenInput}
                onClick={() =>
                  persist({
                    ...draft,
                    codeTitle: undefined,
                    options: {
                      ...draft.options,
                      executionInputs: mergeExecutionInputs(draft.options?.executionInputs, { reuse: null }),
                    },
                  })
                }
              />
            </div>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <DropdownMenu>
              <Tooltip content={steering ? '引导使用当前任务已有材料；添加附件请排队发送' : '添加附件'}>
                <DropdownMenuTrigger asChild>
                  <IconButton
                    label="添加附件"
                    icon={<Plus aria-hidden />}
                    size="sm"
                    disabled={frozenInput || steering}
                  />
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={event => {
                  if (picker || codePicker) event.preventDefault();
                }}
              >
                <DropdownMenuItem
                  disabled={!!workflow || filesFull || !uploadController}
                  onSelect={() => fileInput.current?.click()}
                >
                  <Paperclip aria-hidden />
                  上传本地文件{filesFull && <small className="ml-auto text-kb-fg-muted">最多 {maxInputAssets} 个</small>}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!!workflow || full || !onSearch} onSelect={() => setPicker('page')}>
                  <FileText aria-hidden />
                  添加页面{full && <small className="ml-auto text-kb-fg-muted">最多 5 个</small>}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!!workflow || full || !onSearchCaptures}
                  onSelect={() => setPicker('capture')}
                >
                  <Inbox aria-hidden />
                  添加收集卡片{full && <small className="ml-auto text-kb-fg-muted">最多 5 个</small>}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!!workflow || !codeApi} onSelect={() => setCodePicker(true)}>
                  <FileCode2 aria-hidden />
                  添加代码作品
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {modelChoice ? (
              <AgentModelControl choice={modelChoice} disabled={frozenInput} />
            ) : (
              modelName && (
                <Tooltip content="配置模型服务">
                  <a
                    href="/settings?section=models&returnTo=/agent"
                    aria-label="配置模型服务"
                    title="配置模型服务"
                    className="max-w-36 truncate rounded-full bg-kb-subtle px-2.5 py-1 text-xs text-kb-fg-muted"
                  >
                    {modelName}
                  </a>
                </Tooltip>
              )
            )}
            {uploadController && !steering && !workflow && (
              <span className="hidden @[380px]:inline text-[11px] text-kb-fg-faint">Cmd+V 粘贴截图</span>
            )}
            <div className="ml-auto flex items-center gap-1">
              {activeTask && !workflow && (
                <div
                  role="group"
                  aria-label="发送方式"
                  className="inline-flex h-7 items-center rounded-full bg-kb-subtle p-0.5 text-xs"
                >
                  <Tooltip content="当前任务完成后再处理这条消息">
                    <button
                      type="button"
                      aria-pressed={sendMode === 'queue'}
                      disabled={frozenInput}
                      onClick={() =>
                        persist({
                          ...draft,
                          sendMode: 'queue',
                          options: { ...draft.options, steer: undefined },
                        })
                      }
                      className={`inline-flex h-6 cursor-pointer items-center rounded-full border-0 px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 ${
                        sendMode === 'queue'
                          ? 'bg-kb-tint font-medium text-kb-tint-fg'
                          : 'bg-transparent text-kb-fg-muted hover:text-kb-fg'
                      }`}
                    >
                      排队
                    </button>
                  </Tooltip>
                  <Tooltip content="更新当前任务目标，保留已有材料和用量，不扩大权限">
                    <button
                      type="button"
                      aria-pressed={sendMode === 'steer'}
                      disabled={frozenInput}
                      onClick={() =>
                        persist({
                          ...draft,
                          sendMode: 'steer',
                          options: { ...draft.options, steer: undefined },
                        })
                      }
                      className={`inline-flex h-6 cursor-pointer items-center rounded-full border-0 px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 ${
                        sendMode === 'steer'
                          ? 'bg-kb-tint font-medium text-kb-tint-fg'
                          : 'bg-transparent text-kb-fg-muted hover:text-kb-fg'
                      }`}
                    >
                      引导
                    </button>
                  </Tooltip>
                </div>
              )}
              {running && onStop && (
                <Tooltip content="停止">
                  <IconButton
                    label="停止"
                    icon={<Square aria-hidden />}
                    size="sm"
                    className="rounded-full bg-kb-fg text-kb-surface hover:bg-kb-fg-muted"
                    onClick={onStop}
                    disabled={busy}
                  />
                </Tooltip>
              )}
              <Tooltip content={`${sendLabel} · Enter；Shift+Enter 换行`}>
                <IconButton
                  type="submit"
                  label={sendLabel}
                  icon={<ArrowUp aria-hidden />}
                  size="sm"
                  variant={sendDisabled ? 'ghost' : 'primary'}
                  className={
                    sendDisabled
                      ? 'rounded-full bg-kb-subtle text-kb-fg-faint disabled:opacity-100'
                      : 'rounded-full'
                  }
                  disabled={sendDisabled}
                />
              </Tooltip>
            </div>
          </div>
        </div>
        {workflow && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-kb-fg-muted">
            <span>{workflow.type === 'organize_capture' ? '整理当前卡片' : '修改选定图表'}</span>
            <IconButton
              size="sm"
              label="移除任务目标"
              icon={<X aria-hidden />}
              disabled={frozenInput}
              onClick={() => persist({ ...draft, options: undefined })}
            />
          </div>
        )}
        {!workflow &&
          ((currentDocument && !contexts.some(item => item.id === currentDocument.id)) ||
            (currentCapture && !captures.some(item => item.id === currentCapture.id))) && (
            <div className="mt-1.5 text-[11.5px] text-kb-fg-muted">
              {currentDocument && !contexts.some(item => item.id === currentDocument.id) && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={frozenInput || full || steering}
                  onClick={() => add('page', currentDocument)}
                >
                  附加当前文章
                </Button>
              )}
              {currentCapture && !captures.some(item => item.id === currentCapture.id) && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={frozenInput || full || steering}
                  onClick={() => add('capture', currentCapture)}
                >
                  附加当前卡片
                </Button>
              )}
            </div>
          )}
        {incompatibleAttachments && (
          <p role="status" className="mt-2 text-xs text-kb-warning">
            引导当前任务不能新增材料，请切换为排队发送，或移除新增内容。
          </p>
        )}
        {codePicker && codeApi && (
          <CodeArtifactPicker
            api={codeApi}
            onSelect={chooseCode}
            onClose={() => setCodePicker(false)}
            onNew={() => {
              setCodePicker(false);
              input.current?.focus({ preventScroll: true });
            }}
            onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
          />
        )}
        {uploadError && (
          <p role="alert" className="mt-2 text-xs text-kb-danger">
            {uploadError}
          </p>
        )}
        {adjustmentTooLong && (
          <p role="alert" className="mt-2 text-xs text-kb-warning">
            调整要求会超过 18,000 字符上限，请缩短草稿。原稿已保留。
          </p>
        )}
        {selectionError && (
          <p role="alert" className="mt-2 text-xs text-kb-warning">
            {starter?.workflow
              ? '请先移除其他材料，再开始处理当前目标。'
              : '最多 5 个页面或收集卡片，请移除一个后再附加选区。'}
          </p>
        )}
        {storageError && (
          <div role="alert" className="mt-2 text-xs text-kb-danger">
            草稿尚未保存到本机。
            <Button size="sm" onClick={() => persist(draft)}>
              重试保存草稿
            </Button>
          </div>
        )}
        {picker && (
          <AttachmentPicker
            key={picker}
            kind={picker}
            search={(picker === 'page' ? onSearch : onSearchCaptures)!}
            onAdd={item => add(picker, item)}
            onClose={() => setPicker(null)}
            onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
          />
        )}
      </form>
    </TooltipProvider>
  );
}
