import type { BackendComponents } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClient, QueryClientContext, skipToken, useQuery } from '@tanstack/react-query';
import {
  ArrowUp,
  FileText,
  Inbox,
  Layers,
  Paperclip,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  TextQuote,
  X,
} from 'lucide-react';
import { type ClipboardEvent, type DragEvent, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { AssetApi } from '../../assets/asset-api';
import { AssetUploadController, type AssetUploadSnapshot } from '../../assets/asset-upload-controller';
import type { AgentDocumentWorkflow } from '../conversation/agent-selection';
import { type AgentSkillsApi, agentSkillsQueryKey } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import { type SelectedSkill, SkillPickerPopover } from '../skills/skill-picker-popover';
import {
  type AgentDraft,
  type ArticleAction,
  type DocumentDraftRequest,
  type DocumentDraftSelection,
  type OutputContext,
  readAgentDraft,
  resolveModelSettingsHref,
  type SendOptions,
  type TargetRefMeta,
  writeAgentDraft,
} from './agent-draft-storage';
import { type AgentModelChoice, AgentModelControl } from './agent-model-control';
import { type Attachment, AttachmentPicker, type SearchAttachments } from './attachment-picker';

export type { SendOptions } from './agent-draft-storage';

import {
  ComposerQuickMenu,
  detectQuickMenuTrigger,
  type QuickMenuItem,
  removeQuickMenuToken,
  useComposerQuickMenu,
} from './composer-quick-menu';
import { ComposerDropOverlay, ComposerFileChips, type ComposerInputAsset } from './file-upload-bar';

export const DONTSKB_DOCUMENT_DRAG_MIME = 'application/x-dontskb-document';

function parseDraggedDocument(data: DataTransfer | null | undefined): Attachment | null {
  if (!data) return null;
  const raw = data.getData?.(DONTSKB_DOCUMENT_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string' &&
      parsed.id.trim().length > 0
    ) {
      const title =
        'title' in parsed && typeof parsed.title === 'string' && parsed.title.trim().length > 0
          ? parsed.title.trim()
          : '未命名页面';
      return { id: parsed.id.trim(), title };
    }
  } catch {
    /* Ignore malformed drag payload. */
  }
  return null;
}

function dataTransferTypes(data: DataTransfer | null | undefined): string[] {
  return Array.from(data?.types ?? []);
}

type ExecutionInputs = BackendComponents['schemas']['AgentExecutionInputs'];

function articleDraftPrompt(kind: DocumentDraftRequest['kind'] | undefined): string {
  if (kind === 'create') return '请根据所附产物撰写一篇新文章草稿，供我确认。';
  if (kind === 'insert') return '请将所附产物插入选定文章，并生成修改提案供我确认。';
  return '';
}

function mergeExecutionInputs(
  current: ExecutionInputs | undefined,
  patch: Partial<ExecutionInputs>,
): ExecutionInputs | undefined {
  const next: ExecutionInputs = { ...current, ...patch };
  if (!next.inputAssetIds?.length) delete next.inputAssetIds;
  return next.inputAssetIds?.length ? next : undefined;
}

function parseScopeParts(scope: string): { prefix: string; conversationKey: string } {
  try {
    const parsed: unknown = JSON.parse(scope);
    if (Array.isArray(parsed) && parsed.length >= 2 && parsed.every(item => typeof item === 'string')) {
      return {
        prefix: JSON.stringify(parsed.slice(0, -1)),
        conversationKey: parsed[parsed.length - 1] as string,
      };
    }
  } catch {
    /* Non-JSON scope string. */
  }
  const colonIndex = scope.lastIndexOf(':');
  if (colonIndex !== -1) {
    return {
      prefix: scope.slice(0, colonIndex),
      conversationKey: scope.slice(colonIndex + 1),
    };
  }
  return { prefix: '', conversationKey: scope };
}

function isNewScopeTransition(fromScope: string, toScope: string): boolean {
  if (fromScope === toScope) return false;
  const from = parseScopeParts(fromScope);
  const to = parseScopeParts(toScope);
  return from.prefix === to.prefix && from.conversationKey === '__new__' && to.conversationKey !== '__new__';
}
export function AgentComposer({
  scope,
  presentation = 'docked',
  draftSyncSeq,
  externalSending = false,
  running,
  available,
  busy,
  onSend,
  onStage,
  concurrentSend = false,
  restoreFocus = false,
  onFocusRestored,
  activeTask,
  onSearch,
  onSearchCaptures,
  onLoadTargetDocument,
  currentDocument,
  currentCapture,
  initialCaptures,
  modelName,
  modelChoice,
  selectionRevision,
  onStop,
  starter,
  onStarterConsumed,
  onSelectionTaskSubmitted,
  skillsApi,
  skillsScope = scope,
  assetApi,
  maxInputAssets = 5,
  maxFileBytes = 6 * 1024 * 1024,
}: {
  presentation?: 'docked' | 'hero' | undefined;
  draftSyncSeq?: number | undefined;
  externalSending?: boolean | undefined;
  skillsApi?: AgentSkillsApi | undefined;
  skillsScope?: string | undefined;
  assetApi?: AssetApi | undefined;
  maxInputAssets?: number | undefined;
  maxFileBytes?: number | undefined;
  scope: string;
  running: boolean;
  available: boolean;
  busy: boolean;
  onSend: (operationId: string, goal: string, options?: SendOptions) => Promise<boolean | 'rejected'>;
  onStage?: (
    operationId: string,
    goal: string,
    options?: SendOptions,
    draft?: AgentDraft,
    hadFocus?: boolean,
  ) => boolean;
  concurrentSend?: boolean;
  restoreFocus?: boolean;
  onFocusRestored?: () => void;
  activeTask?: { id: string; goalRevision: number } | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  onLoadTargetDocument?: ((id: string, signal: AbortSignal) => Promise<Attachment & { revision: number }>) | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  initialCaptures?: Attachment[] | undefined;
  modelName?: string | undefined;
  selectionRevision?: number | undefined;
  modelChoice?: AgentModelChoice | undefined;
  onStop?: (() => void) | undefined;
  onSelectionTaskSubmitted?: ((operationId: string, documentId: string) => void) | undefined;
  starter?:
    | {
        id: string;
        text: string;
        prompt?: string | undefined;
        append?: boolean;
        selection?: boolean;
        document?: Attachment | undefined;
        captures?: Attachment[] | undefined;
        workflow?: AgentDocumentWorkflow | undefined;
        articleAction?: ArticleAction | undefined;
        targetRef?: BackendComponents['schemas']['AgentWorkRef'] | undefined;
        targetRefMeta?: TargetRefMeta | undefined;
        rework?: boolean | undefined;
        autoSend?: boolean | undefined;
      }
    | undefined;
  onStarterConsumed?: (() => void) | undefined;
}) {
  const [draft, setDraft] = useState<AgentDraft>(() => readAgentDraft(scope));
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [adjustmentTooLong, setAdjustmentTooLong] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(0);
  const composing = useRef(false);
  const [isComposingState, setIsComposingState] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!restoreFocus) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement === null)
        input.current?.focus({ preventScroll: true });
      onFocusRestored?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreFocus, onFocusRestored]);
  const quickMenuId = useId();
  const [caret, setCaret] = useState(() => draft.text.length);
  const [dismissedTrigger, setDismissedTrigger] = useState<string | null>(null);
  const consumedStarter = useRef<string | undefined>(undefined);
  const autoSendStarter = useRef<{
    text: string;
    workflow?: AgentDocumentWorkflow | undefined;
    selectionId?: string | undefined;
  } | null>(null);
  const [skillPicker, setSkillPicker] = useState(false);
  const [picker, setPicker] = useState<'page' | 'capture' | null>(null);
  const [articleTargetSource, setArticleTargetSource] = useState<OutputContext>();
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'file' | 'document' | null>(null);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const appliedInitialCaptures = useRef<string | null>(null);
  const uploadController = useMemo(() => (assetApi ? new AssetUploadController(assetApi) : null), [assetApi]);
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
  const prevScope = useRef(scope);
  const prevSyncSeq = useRef(draftSyncSeq);
  useEffect(() => {
    const scopeChanged = prevScope.current !== scope;
    const syncSeqChanged = prevSyncSeq.current !== draftSyncSeq;
    if (!scopeChanged && !syncSeqChanged) return;
    const previousScope = prevScope.current;
    prevScope.current = scope;
    prevSyncSeq.current = draftSyncSeq;
    const restored = readAgentDraft(scope);
    const prevDraft = draftRef.current;
    const draftChanged = JSON.stringify(restored) !== JSON.stringify(prevDraft);
    if (scopeChanged) {
      const newToCreated = isNewScopeTransition(previousScope, scope);
      if (!newToCreated) {
        setAdjustmentTooLong(false);
        setStorageError(false);
        setSelectionError(false);
        setUploadError(null);
        setDismissedTrigger(null);
        setSkillPicker(false);
        setPicker(null);
        setArticleTargetSource(undefined);
        dragDepth.current = 0;
        setDragMode(null);
        consumedStarter.current = undefined;
        autoSendStarter.current = null;
        appliedInitialCaptures.current = null;
        for (const pendingUpload of uploadController?.all() ?? []) {
          uploadController?.remove(pendingUpload.id);
        }
        setCaret(restored.text.length);
      } else {
        if (appliedInitialCaptures.current?.startsWith(`${previousScope}:`)) {
          appliedInitialCaptures.current = `${scope}${appliedInitialCaptures.current.slice(previousScope.length)}`;
        }
        if (restored.text !== prevDraft.text) {
          setCaret(current => Math.min(current, restored.text.length));
        }
      }
    }
    if (draftChanged) {
      draftRef.current = restored;
      setDraft(restored);
    }
  }, [draftSyncSeq, scope, uploadController]);
  const frozenInput = !!draft.operationId || (!onStage && (sending || externalSending));
  const contexts = draft.options?.contexts ?? [];
  const captures = draft.options?.captures ?? [];
  const inputAssets = draft.inputAssets ?? [];
  const selectedSkills = draft.selectedSkills ?? [];
  const full = contexts.length + captures.length >= 5;
  const filesFull = inputAssets.length + pendingUploads.length >= maxInputAssets;
  const sendMode = draft.sendMode ?? (draft.options?.steer ? 'steer' : 'queue');
  const steering = !!activeTask && sendMode === 'steer';
  const executionInputs = draft.options?.executionInputs;
  const workflow = draft.options?.workflow;
  const targetRef = draft.options?.targetRef;
  const targetRefMeta = draft.options?.targetRefMeta;
  const outputContext = draft.options?.outputContext;
  const documentDraft = draft.options?.documentDraft;
  const articlePrompt = articleDraftPrompt(documentDraft?.request.kind);
  const isRework = Boolean(draft.options?.rework);
  const hasPendingUploads = pendingUploads.length > 0;
  const incompatibleAttachments =
    !draft.operationId &&
    steering &&
    (contexts.length + captures.length + inputAssets.length + selectedSkills.length > 0 ||
      !!executionInputs ||
      !!targetRef ||
      !!outputContext);
  function persist(nextOrUpdater: AgentDraft | ((prev: AgentDraft) => AgentDraft)): boolean {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(draftRef.current) : nextOrUpdater;
    draftRef.current = next;
    autoSendStarter.current = null;
    setDraft(next);
    try {
      writeAgentDraft(scopeRef.current, next);
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }
  function selectArticleDraft(source: OutputContext, target: DocumentDraftSelection) {
    if (frozenInput) return false;
    return persist(prev => {
      const {
        targetRef: _target,
        targetRefMeta: _meta,
        rework: _rework,
        workflow: _workflow,
        ...options
      } = prev.options ?? {};
      return {
        ...prev,
        sendMode: 'queue',
        options: { ...options, steer: undefined, outputContext: source, documentDraft: target },
      };
    });
  }
  function updateSelectedSkills(next: SelectedSkill[] | ((prev: SelectedSkill[]) => SelectedSkill[])) {
    if (frozenInput) return;
    persist(prev => {
      const resolved = typeof next === 'function' ? next(prev.selectedSkills ?? []) : next;
      const bounded = resolved.slice(0, MAX_SELECTED_SKILLS);
      const nextSkillIds = bounded.map(item => item.id);
      const nextOptions: SendOptions = { ...prev.options };
      if (nextSkillIds.length) nextOptions.skillIds = nextSkillIds;
      else delete nextOptions.skillIds;
      return {
        ...prev,
        selectedSkills: bounded,
        options: nextOptions,
      };
    });
  }
  function removeSelectedSkill(id: string) {
    updateSelectedSkills(prev => prev.filter(item => item.id !== id));
  }
  function removeUploadedFile(id: string) {
    if (frozenInput) return;
    persist(prev => {
      const nextAssets = (prev.inputAssets ?? []).filter(item => item.id !== id);
      const nextIds = nextAssets.map(item => item.id);
      return {
        ...prev,
        inputAssets: nextAssets,
        options: {
          ...prev.options,
          executionInputs: mergeExecutionInputs(prev.options?.executionInputs, {
            inputAssetIds: nextIds,
          }),
        },
      };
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
        persist(latest => {
          if (latest.operationId) return latest;
          const currentAssets = latest.inputAssets ?? [];
          if (currentAssets.some(item => item.id === asset.id)) return latest;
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
          return {
            ...latest,
            inputAssets: nextAssets,
            options: {
              ...latest.options,
              executionInputs: mergeExecutionInputs(latest.options?.executionInputs, {
                inputAssetIds: nextAssets.map(item => item.id),
              }),
            },
          };
        });
      });
    }
    if (errors.length) setUploadError(errors[0]!);
  }
  function handleDragEnter(event: DragEvent<HTMLFormElement>) {
    if (frozenInput || steering || !!workflow) return;
    const types = dataTransferTypes(event.dataTransfer);
    const isDocument = types.includes(DONTSKB_DOCUMENT_DRAG_MIME);
    const isFiles = Boolean(uploadController) && types.includes('Files');
    if (!isDocument && !isFiles) return;
    event.preventDefault();
    dragDepth.current++;
    setDragMode(isDocument ? 'document' : 'file');
  }
  function handleDragOver(event: DragEvent<HTMLFormElement>) {
    if (frozenInput || steering || !!workflow) return;
    const types = dataTransferTypes(event.dataTransfer);
    const isDocument = types.includes(DONTSKB_DOCUMENT_DRAG_MIME);
    const isFiles = Boolean(uploadController) && types.includes('Files');
    if (!isDocument && !isFiles) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragMode(isDocument ? 'document' : 'file');
  }
  function handleDragLeave(event: DragEvent<HTMLFormElement>) {
    if (!dragDepth.current) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragMode(null);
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
    setDragMode(null);
    if (frozenInput || steering || !!workflow) return;
    const draggedDoc = parseDraggedDocument(event.dataTransfer);
    if (draggedDoc) {
      event.preventDefault();
      setUploadError(null);
      if (contexts.some(item => item.id === draggedDoc.id)) {
        input.current?.focus({ preventScroll: true });
        return;
      }
      if (full) {
        setUploadError('最多挂载 5 个页面或收集卡片。');
        return;
      }
      persist(prev => {
        const prevContexts = prev.options?.contexts ?? [];
        const prevCaptures = prev.options?.captures ?? [];
        if (prevContexts.some(item => item.id === draggedDoc.id) || prevContexts.length + prevCaptures.length >= 5) {
          return prev;
        }
        return {
          ...prev,
          options: {
            ...prev.options,
            contexts: [...prevContexts, draggedDoc],
          },
        };
      });
      input.current?.focus({ preventScroll: true });
      return;
    }
    if (!uploadController) return;
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    startFileUploads(event.dataTransfer.files);
  }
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
    persist(prev => {
      if (
        prev.operationId ||
        prev.text ||
        (prev.options?.captures?.length ?? 0) > 0 ||
        (prev.options?.contexts?.length ?? 0) > 0 ||
        prev.options?.workflow
      ) {
        return prev;
      }
      return {
        ...prev,
        options: {
          ...prev.options,
          captures: initialCaptures.slice(0, 5),
        },
      };
    });
  }, [scope, initialCapturesKey]);
  useEffect(() => {
    if (!starter || consumedStarter.current === starter.id || frozenInput || storageError) return;
    const latest = draftRef.current;
    if (starter.workflow) {
      const latestContexts = latest.options?.contexts ?? [];
      const latestCaptures = latest.options?.captures ?? [];
      const latestInputAssets = latest.inputAssets ?? [];
      const latestSkills = latest.selectedSkills ?? [];
      if (
        latestContexts.length ||
        latestCaptures.length ||
        latestInputAssets.length ||
        latestSkills.length ||
        hasPendingUploads ||
        latest.options?.executionInputs ||
        latest.options?.outputContext ||
        latest.selection
      ) {
        setSelectionError(true);
        return;
      }
      if (
        !persist(prev => ({
          ...prev,
          text: prev.text || starter.text,
          sendMode: 'queue',
          options: { workflow: starter.workflow },
        }))
      )
        return;
      if ((!latest.text || latest.text === starter.text) && starter.autoSend) {
        autoSendStarter.current = { text: starter.text, workflow: starter.workflow };
      }
      setSelectionError(false);
      input.current?.focus({ preventScroll: true });
    } else if (starter.articleAction) {
      const { kind, source } = starter.articleAction;
      if (kind === 'create') {
        if (!selectArticleDraft(source, { request: { kind: 'create' } })) return;
        input.current?.focus({ preventScroll: true });
      } else if (onSearch && onLoadTargetDocument) {
        autoSendStarter.current = null;
        setArticleTargetSource(source);
      }
      setSelectionError(false);
    } else if (starter.targetRef) {
      if (
        !persist(prev => ({
          ...prev,
          text: starter.text
            ? starter.append && prev.text
              ? `${prev.text}\n\n${starter.text}`
              : prev.text || starter.text
            : prev.text,
          sendMode: 'queue',
          options: {
            ...prev.options,
            steer: undefined,
            targetRef: starter.targetRef,
            targetRefMeta: starter.targetRefMeta,
            rework: starter.rework ?? false,
            outputContext: undefined,
            documentDraft: undefined,
          },
        }))
      )
        return;
      setSelectionError(false);
      input.current?.focus({ preventScroll: true });
    } else if (starter.selection) {
      const source = starter.document ?? currentDocument;
      if (!source) return;
      const latestContexts = latest.options?.contexts ?? [];
      const latestCaptures = latest.options?.captures ?? [];
      const attached = latestContexts.some(item => item.id === source.id);
      if (!attached && latestContexts.length + latestCaptures.length >= 5) {
        setSelectionError(true);
        return;
      }
      const presetPrompt = starter.prompt?.trim();
      const hasSelectionText = starter.text.trim().length > 0;
      const canFillPrompt = Boolean(presetPrompt) && (!latest.text.trim() || latest.text === presetPrompt);
      const nextText = canFillPrompt && presetPrompt ? presetPrompt : latest.text;
      const shouldAutoSend = Boolean(starter.autoSend && canFillPrompt && presetPrompt);
      if (
        !persist(prev => {
          const prevContexts = prev.options?.contexts ?? [];
          const prevAttached = prevContexts.some(item => item.id === source.id);
          const prevCanFillPrompt = Boolean(presetPrompt) && (!prev.text.trim() || prev.text === presetPrompt);
          return {
            ...prev,
            text: prevCanFillPrompt && presetPrompt ? presetPrompt : prev.text,
            selection: hasSelectionText ? { id: starter.id, text: starter.text, documentId: source.id } : undefined,
            ...(shouldAutoSend && steering ? { sendMode: 'queue' as const } : {}),
            options: {
              ...prev.options,
              contexts: prevAttached
                ? prevContexts
                : [
                    ...prevContexts,
                    {
                      id: source.id,
                      title: source.title,
                      ...(source.revision !== undefined ? { revision: source.revision } : {}),
                    },
                  ],
              ...(shouldAutoSend && steering ? { steer: undefined } : {}),
            },
          };
        })
      )
        return;
      if (shouldAutoSend && presetPrompt && nextText === presetPrompt) {
        autoSendStarter.current = {
          text: presetPrompt,
          ...(hasSelectionText ? { selectionId: starter.id } : {}),
        };
      }
      setSelectionError(false);
      input.current?.focus({ preventScroll: true });
    } else if (!latest.text || starter.append) {
      const text = starter.append && latest.text ? `${latest.text}\n\n${starter.text}` : starter.text;
      if (text.length > 18000) {
        consumedStarter.current = starter.id;
        onStarterConsumed?.();
        setAdjustmentTooLong(true);
        return;
      }
      setAdjustmentTooLong(false);
      const hadText = Boolean(latest.text);
      if (
        !persist(prev => {
          const prevCaptures = prev.options?.captures ?? [];
          const mergedCaptures = starter.captures?.length
            ? [
                ...prevCaptures,
                ...starter.captures.filter(item => !prevCaptures.some(existing => existing.id === item.id)),
              ].slice(0, 5)
            : undefined;
          return {
            ...prev,
            text: starter.append && prev.text ? `${prev.text}\n\n${starter.text}` : starter.text,
            ...(mergedCaptures
              ? {
                  options: {
                    ...prev.options,
                    captures: mergedCaptures,
                  },
                }
              : {}),
          };
        })
      )
        return;
      if (!hadText && starter.autoSend && text.trim()) {
        autoSendStarter.current = { text };
      }
      input.current?.focus({ preventScroll: true });
    }
    consumedStarter.current = starter.id;
    onStarterConsumed?.();
  }, [starter?.id, frozenInput, full, currentDocument?.id, draft.options, draft.text, storageError]);
  // 现代浏览器由 Textarea 的 field-sizing: content 原生自适应高度，仅在不支持时回退到 JS 测量。
  useEffect(() => {
    if (!input.current) return;
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) {
      input.current.style.height = '';
      return;
    }
    input.current.style.height = 'auto';
    input.current.style.height = `${Math.min(input.current.scrollHeight, 184)}px`;
  }, [draft.text, presentation]);
  function add(kind: 'page' | 'capture', item: Attachment) {
    if (frozenInput || full) return;
    const field = kind === 'page' ? 'contexts' : 'captures';
    persist(prev => {
      const items = prev.options?.[field] ?? [];
      const total = (prev.options?.contexts?.length ?? 0) + (prev.options?.captures?.length ?? 0);
      if (total >= 5 || items.some(value => value.id === item.id)) return prev;
      return { ...prev, options: { ...prev.options, [field]: [...items, item] } };
    });
    setPicker(null);
    input.current?.focus({ preventScroll: true });
  }
  async function send() {
    const currentDraft = draftRef.current;
    const text = currentDraft.text.trim()
      ? currentDraft.text
      : articleDraftPrompt(currentDraft.options?.documentDraft?.request.kind);
    if (
      (sendingNow.current > 0 && !concurrentSend) ||
      (busy && !concurrentSend) ||
      !available ||
      !text ||
      articleTargetSource ||
      incompatibleAttachments ||
      hasPendingUploads
    )
      return;
    const options = currentDraft.operationId
      ? currentDraft.options
      : {
          ...currentDraft.options,
          steer: steering ? activeTask : undefined,
          expectedSelectionRevision: steering ? undefined : selectionRevision,
        };
    const frozen: AgentDraft = {
      ...currentDraft,
      text,
      options: options && Object.values(options).some(value => value !== undefined) ? options : undefined,
      sendMode,
      operationId: currentDraft.operationId ?? crypto.randomUUID(),
    };
    if (!persist(frozen)) return;
    sendingNow.current += 1;
    setSending(true);
    if (frozen.selection && frozen.operationId) {
      onSelectionTaskSubmitted?.(frozen.operationId, frozen.selection.documentId);
    }
    const goal = frozen.selection
      ? `${frozen.selection.text
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => `> ${line}`)
          .join('\n')}\n\n${frozen.text}`
      : frozen.text;
    try {
      if (onStage) {
        if (!onStage(frozen.operationId!, goal, frozen.options, frozen, document.activeElement === input.current))
          return;
        if (
          !persist({ text: '', sendMode, inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } })
        )
          return;
        await onSend(frozen.operationId!, goal, frozen.options);
        return;
      }
      const sendScope = scopeRef.current;
      const outcome = frozen.options
        ? await onSend(frozen.operationId!, goal, frozen.options)
        : await onSend(frozen.operationId!, goal);
      if (scopeRef.current !== sendScope) return;
      const current = readAgentDraft(sendScope);
      if (JSON.stringify(current) !== JSON.stringify(frozen)) {
        draftRef.current = current;
        setDraft(current);
        return;
      }
      if (outcome === 'rejected') {
        persist(prev => (prev.operationId === frozen.operationId ? { ...frozen, operationId: undefined } : prev));
      }
      if (outcome === true) {
        persist({ text: '', sendMode, inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } });
      }
    } catch {
      /* Unknown result keeps the exact operation and frozen input for replay. */
    } finally {
      sendingNow.current -= 1;
      setSending(sendingNow.current > 0);
    }
  }
  const sendLabel = draft.operationId ? '核实并重试' : steering ? '发送引导' : running ? '排队发送' : '发送';
  const sendDisabled =
    (sending && !concurrentSend) ||
    (externalSending && !concurrentSend) ||
    (busy && !concurrentSend) ||
    !available ||
    (!draft.text.trim() && !articlePrompt) ||
    storageError ||
    !!articleTargetSource ||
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
      draft.operationId ||
      incompatibleAttachments ||
      hasPendingUploads
    )
      return;
    const initial = autoSendStarter.current;
    autoSendStarter.current = null;
    if (
      draft.text !== initial.text ||
      (initial.workflow !== undefined && workflow !== initial.workflow) ||
      (initial.selectionId !== undefined && draft.selection?.id !== initial.selectionId)
    )
      return;
    input.current?.form?.requestSubmit();
  }, [
    available,
    busy,
    sending,
    storageError,
    draft.text,
    draft.operationId,
    draft.options,
    draft.selection?.id,
    selectionRevision,
    incompatibleAttachments,
    hasPendingUploads,
  ]);
  const attachedPageIds = useMemo(() => new Set(contexts.map(item => item.id)), [contexts]);
  const attachedCaptureIds = useMemo(() => new Set(captures.map(item => item.id)), [captures]);
  const attachedSkillIds = useMemo(() => new Set(selectedSkills.map(item => item.id)), [selectedSkills]);
  const rawQuickTrigger =
    frozenInput || steering || !!workflow || isComposingState
      ? null
      : detectQuickMenuTrigger(draft.text, caret, {
          mention: Boolean(onSearch || onSearchCaptures),
          skill: Boolean(skillsApi),
        });
  const rawTriggerKey = rawQuickTrigger ? `${rawQuickTrigger.mode}:${rawQuickTrigger.start}` : null;
  const quickTrigger = rawTriggerKey && rawTriggerKey === dismissedTrigger ? null : rawQuickTrigger;
  useEffect(() => {
    if (dismissedTrigger && rawTriggerKey !== dismissedTrigger) {
      setDismissedTrigger(null);
    }
  }, [dismissedTrigger, rawTriggerKey]);
  const appQueryClient = useContext(QueryClientContext);
  const [queryClient] = useState(() => appQueryClient ?? new QueryClient());
  const skillCatalog = useQuery(
    {
      queryKey: [...agentSkillsQueryKey, skillsScope],
      queryFn: skillsApi ? ({ signal }) => skillsApi.list(undefined, signal) : skipToken,
      staleTime: 60_000,
      retry: false,
    },
    queryClient,
  );
  const quickMenu = useComposerQuickMenu({
    trigger: quickTrigger,
    onSearch,
    onSearchCaptures,
    skills: skillCatalog.data,
    skillsLoading: skillCatalog.isLoading,
    skillsError: skillCatalog.isError && !skillCatalog.data,
    attachedPageIds,
    attachedCaptureIds,
    attachedSkillIds,
  });
  function selectQuickMenuItem(item: QuickMenuItem) {
    if (frozenInput || !quickTrigger) return;
    if ((item.kind === 'page' || item.kind === 'capture') && !item.attached && full) {
      setUploadError('最多挂载 5 个页面或收集卡片。');
      setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
      input.current?.focus({ preventScroll: true });
      return;
    }
    if (item.kind === 'skill' && !item.attached && selectedSkills.length >= MAX_SELECTED_SKILLS) {
      setUploadError(`最多挂载 ${MAX_SELECTED_SKILLS} 个技能。`);
      setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
      input.current?.focus({ preventScroll: true });
      return;
    }
    let nextCaret = caret;
    persist(prev => {
      const removed = removeQuickMenuToken(prev.text, quickTrigger);
      nextCaret = removed.caret;
      if (item.kind === 'page' || item.kind === 'capture') {
        const field = item.kind === 'page' ? 'contexts' : 'captures';
        const existing = prev.options?.[field] ?? [];
        const total = (prev.options?.contexts?.length ?? 0) + (prev.options?.captures?.length ?? 0);
        if (!item.attached && total >= 5) return { ...prev, text: removed.text };
        const nextList = existing.some(entry => entry.id === item.id)
          ? existing
          : [...existing, { id: item.id, title: item.title }];
        return {
          ...prev,
          text: removed.text,
          options: { ...prev.options, [field]: nextList },
        };
      }
      const prevSkills = prev.selectedSkills ?? [];
      if (!item.attached && prevSkills.length >= MAX_SELECTED_SKILLS) return { ...prev, text: removed.text };
      const nextSkills = prevSkills.some(entry => entry.id === item.id)
        ? prevSkills
        : [...prevSkills, { id: item.id, name: item.name, builtin: item.builtin }].slice(0, MAX_SELECTED_SKILLS);
      const nextSkillIds = nextSkills.map(entry => entry.id);
      const nextOptions: SendOptions = { ...prev.options };
      if (nextSkillIds.length) nextOptions.skillIds = nextSkillIds;
      else delete nextOptions.skillIds;
      return {
        ...prev,
        text: removed.text,
        selectedSkills: nextSkills,
        options: nextOptions,
      };
    });
    setCaret(nextCaret);
    setDismissedTrigger(null);
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }
  function chip(item: Attachment, kind: 'page' | 'capture') {
    const Icon = kind === 'page' ? FileText : Inbox;
    return (
      <span
        key={`${kind}:${item.id}`}
        className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-sidebar pl-2 pr-1 text-xs text-kb-fg"
      >
        <Icon aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
        <a
          className="max-w-44 truncate text-kb-fg no-underline hover:underline"
          href={`/${kind === 'page' ? 'documents' : 'captures'}/${encodeURIComponent(item.id)}`}
          aria-label={`查看当前${kind === 'page' ? '文章' : '收集项'} ${item.title}`}
        >
          {item.title}
        </a>
        <Tooltip content="移除附件">
          <IconButton
            size="sm"
            className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
            label={`${kind === 'page' ? '移除上下文' : '移除卡片'} ${item.title}`}
            icon={<X aria-hidden />}
            disabled={frozenInput}
            onClick={() =>
              persist(prev => {
                const prevItems = prev.options?.[kind === 'page' ? 'contexts' : 'captures'] ?? [];
                return {
                  ...prev,
                  selection: kind === 'page' && prev.selection?.documentId === item.id ? undefined : prev.selection,
                  options: {
                    ...prev.options,
                    [kind === 'page' ? 'contexts' : 'captures']: prevItems.filter(value => value.id !== item.id),
                  },
                };
              })
            }
          />
        </Tooltip>
      </span>
    );
  }
  const hasQuickAttach =
    !workflow &&
    ((currentDocument && !contexts.some(item => item.id === currentDocument.id)) ||
      (currentCapture && !captures.some(item => item.id === currentCapture.id)));
  const hasAttachedContext =
    !!targetRef ||
    !!outputContext ||
    contexts.length > 0 ||
    captures.length > 0 ||
    inputAssets.length > 0 ||
    pendingUploads.length > 0 ||
    selectedSkills.length > 0 ||
    !!draft.selection;
  const isHero = presentation === 'hero';
  return (
    <TooltipProvider>
      <form
        className={cn('@container shrink-0 font-kb-ui text-kb-fg', isHero ? 'w-full' : 'px-3 pb-3 pt-1 sm:px-4')}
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
        <div
          className={cn(
            'relative rounded-[18px] border border-kb-line bg-kb-surface shadow-kb-surface transition-[border-color,box-shadow] duration-(--kb-dur-fast) hover:border-kb-line-strong focus-within:border-kb-line-strong focus-within:ring-[2px] focus-within:ring-kb-ring',
            steering && 'border-kb-primary/45 ring-[1px] ring-kb-primary/10 hover:border-kb-primary/65 focus-within:border-kb-primary',
            isHero && 'shadow-kb-surface',
          )}
        >
          <ComposerDropOverlay visible={dragMode !== null} mode={dragMode ?? 'file'} />
          {quickTrigger && (
            <ComposerQuickMenu
              id={quickMenuId}
              mode={quickTrigger.mode}
              query={quickTrigger.query}
              items={quickMenu.items}
              loading={quickMenu.loading}
              error={quickMenu.error}
              activeIndex={quickMenu.activeIndex}
              contextLimitReached={full}
              skillLimitReached={selectedSkills.length >= MAX_SELECTED_SKILLS}
              onHoverIndex={quickMenu.setActiveIndex}
              onSelect={selectQuickMenuItem}
            />
          )}
          {(workflow || hasQuickAttach) && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-t-[17px] border-b border-kb-line/60 bg-kb-sidebar/40 px-3.5 py-1.5 text-xs text-kb-fg-muted">
              {workflow && (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium text-kb-fg">
                    <Sparkles aria-hidden className="size-3.5 text-kb-primary" />
                    {workflow.type === 'organize_capture' ? '按卡片生成文章' : '修改选定图表'}
                  </span>
                  <IconButton
                    size="sm"
                    className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                    label="移除任务目标"
                    icon={<X aria-hidden />}
                    disabled={frozenInput}
                    onClick={() => persist(prev => ({ ...prev, options: undefined }))}
                  />
                </>
              )}
              {!workflow && currentDocument && !contexts.some(item => item.id === currentDocument.id) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 max-w-full gap-1.5 rounded-kb-menu-item border border-kb-line/80 bg-kb-surface px-2.5 text-[11.5px] font-normal text-kb-fg-muted shadow-kb-card hover:border-kb-line-strong hover:bg-kb-hover hover:text-kb-fg"
                  disabled={frozenInput || full || steering}
                  onClick={() => add('page', currentDocument)}
                >
                  <FileText aria-hidden className="size-3 shrink-0 text-kb-primary" />
                  附加当前文章
                </Button>
              )}
              {!workflow && currentCapture && !captures.some(item => item.id === currentCapture.id) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 max-w-full gap-1.5 rounded-kb-menu-item border border-kb-line/80 bg-kb-surface px-2.5 text-[11.5px] font-normal text-kb-fg-muted shadow-kb-card hover:border-kb-line-strong hover:bg-kb-hover hover:text-kb-fg"
                  disabled={frozenInput || full || steering}
                  onClick={() => add('capture', currentCapture)}
                >
                  <Inbox aria-hidden className="size-3 shrink-0 text-kb-primary" />
                  附加当前卡片
                </Button>
              )}
            </div>
          )}
          {hasAttachedContext && (
            <div aria-label="已附加上下文" className="flex flex-wrap gap-1.5 px-3.5 pt-2.5 pb-0.5">
              {outputContext && (
                <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-sidebar pl-2 pr-1 text-xs text-kb-fg">
                  <Layers aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                  <span
                    className="min-w-0 max-w-44 truncate"
                    title={outputContext.ref.relativePath ?? outputContext.title}
                  >
                    {outputContext.title}
                  </span>
                  <span className="shrink-0 text-kb-fg-muted"> · v{outputContext.ref.version}</span>
                  <Tooltip content={documentDraft ? '移除源文件和文章目标' : '移除源文件'}>
                    <IconButton
                      size="sm"
                      className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                      label={`移除源文件 ${outputContext.title}`}
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() =>
                        persist(prev => ({
                          ...prev,
                          options: { ...prev.options, outputContext: undefined, documentDraft: undefined },
                        }))
                      }
                    />
                  </Tooltip>
                </span>
              )}
              {documentDraft && (
                <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-primary/25 bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg">
                  <FileText aria-hidden className="size-3.5 shrink-0" />
                  {documentDraft.request.kind === 'insert' ? (
                    <>
                      <button
                        type="button"
                        aria-label={`重新选择目标文章 ${documentDraft.title}`}
                        title={documentDraft.title}
                        className="min-w-0 max-w-44 cursor-pointer truncate hover:underline disabled:cursor-default"
                        disabled={frozenInput || !outputContext || !onSearch || !onLoadTargetDocument}
                        onClick={() => setArticleTargetSource(outputContext)}
                      >
                        插入《{documentDraft.title}》
                      </button>
                      <span className="shrink-0 text-kb-fg-muted">第 {documentDraft.request.baseRevision} 版</span>
                    </>
                  ) : (
                    <span>新建文章</span>
                  )}
                  <Tooltip content="移除文章目标">
                    <IconButton
                      size="sm"
                      className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                      label="移除文章目标"
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() =>
                        persist(prev => ({ ...prev, options: { ...prev.options, documentDraft: undefined } }))
                      }
                    />
                  </Tooltip>
                </span>
              )}
              {targetRef && (
                <span
                  data-slot="composer-target-ref-chip"
                  className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-primary/25 bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg"
                >
                  {isRework ? (
                    <RotateCcw aria-hidden className="size-3.5 shrink-0" />
                  ) : (
                    <Layers aria-hidden className="size-3.5 shrink-0" />
                  )}
                  <span className="min-w-0 max-w-56 truncate">
                    {isRework ? '返工' : '正在修改'}《{targetRefMeta?.title || '已选成果'}》
                    {targetRefMeta?.versionLabel ?? ''}
                  </span>
                  <button
                    type="button"
                    disabled={frozenInput}
                    aria-pressed={isRework}
                    onClick={() =>
                      persist(prev => ({
                        ...prev,
                        options: { ...prev.options, rework: !prev.options?.rework },
                      }))
                    }
                    className="shrink-0 cursor-pointer rounded border border-kb-primary/20 bg-kb-surface/70 px-1.5 py-0.5 text-[10.5px] font-medium text-kb-tint-fg transition-colors hover:bg-kb-surface disabled:pointer-events-none disabled:opacity-50"
                  >
                    {isRework ? '改为修改' : '标记返工'}
                  </button>
                  <Tooltip content="取消修改目标">
                    <IconButton
                      size="sm"
                      className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                      label="取消修改目标"
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() =>
                        persist(prev => {
                          const { targetRef: _r, targetRefMeta: _m, rework: _w, ...rest } = prev.options ?? {};
                          return { ...prev, options: rest };
                        })
                      }
                    />
                  </Tooltip>
                </span>
              )}
              {contexts.map(item => chip(item, 'page'))}
              {draft.selection && (
                <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-sidebar pl-2 pr-1 text-xs text-kb-fg">
                  <TextQuote aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                  <span className="min-w-0 truncate">
                    选区 · {Array.from(draft.selection.text).slice(0, 40).join('')}
                    {Array.from(draft.selection.text).length > 40 ? '…' : ''}
                  </span>
                  <Tooltip content="移除选区">
                    <IconButton
                      size="sm"
                      className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                      label="移除选区"
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() => persist(prev => ({ ...prev, selection: undefined }))}
                    />
                  </Tooltip>
                </span>
              )}
              {captures.map(item => chip(item, 'capture'))}
              {selectedSkills.map(skill => (
                <span
                  key={`skill:${skill.id}`}
                  className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-primary/25 bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg"
                >
                  <Sparkles aria-hidden className="size-3.5 shrink-0" />
                  <span className="min-w-0 max-w-44 truncate">{skill.name}</span>
                  <Tooltip content="移除技能">
                    <IconButton
                      size="sm"
                      className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                      label={`移除技能 ${skill.name}`}
                      icon={<X aria-hidden />}
                      disabled={frozenInput}
                      onClick={() => removeSelectedSkill(skill.id)}
                    />
                  </Tooltip>
                </span>
              ))}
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
            aria-expanded={quickTrigger ? true : undefined}
            aria-controls={quickTrigger ? quickMenuId : undefined}
            rows={isHero ? 2 : 1}
            maxLength={18000}
            value={draft.text}
            readOnly={frozenInput}
            className={cn(
              'max-h-[184px] resize-none overflow-y-auto rounded-none border-0 bg-transparent leading-6 placeholder:text-kb-fg-faint focus-visible:bg-transparent focus-visible:ring-0 pointer-coarse:min-h-11',
              isHero
                ? cn('min-h-[68px] px-4 pb-1.5 text-[15px]', hasAttachedContext ? 'pt-2' : 'pt-3.5')
                : cn('min-h-[42px] px-3.5 pb-1.5 text-sm', hasAttachedContext ? 'pt-2' : 'pt-3'),
            )}
            placeholder={
              articlePrompt ||
              (workflow?.type === 'replace_article_diagram'
                ? '描述你想怎样修改这张图…'
                : steering
                  ? '补充当前任务的要求…'
                  : running
                    ? '当前任务结束后，再处理这个问题…'
                    : '给 Agent 发送消息…（输入 @ 引用页面，/ 调用技能）')
            }
            onPaste={handlePaste}
            onChange={event => {
              const nextValue = event.target.value;
              const nextCaret = event.target.selectionStart ?? nextValue.length;
              setCaret(nextCaret);
              persist(prev => ({ ...prev, text: nextValue }));
              setAdjustmentTooLong(false);
            }}
            onSelect={event => {
              setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
            }}
            onClick={event => {
              setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
            }}
            onCompositionStart={() => {
              composing.current = true;
              setIsComposingState(true);
            }}
            onCompositionEnd={event => {
              composing.current = false;
              setIsComposingState(false);
              setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
            }}
            onKeyDown={event => {
              if (quickTrigger && !isImeComposing(event) && !composing.current) {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  quickMenu.moveActive(1);
                  return;
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  quickMenu.moveActive(-1);
                  return;
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
                  return;
                }
                if (((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') && quickMenu.activeItem) {
                  event.preventDefault();
                  selectQuickMenuItem(quickMenu.activeItem);
                  return;
                }
              }
              if (event.key === 'Enter' && !event.shiftKey && !isImeComposing(event) && !composing.current) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-3 pb-2.5 pt-1">
            <div className="flex min-w-0 items-center gap-1">
              <DropdownMenu>
                <Tooltip content={steering ? '插入引导使用当前任务已有材料；添加附件请切换为加入队列' : '添加附件'}>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      label="添加附件"
                      icon={<Plus aria-hidden />}
                      size="sm"
                      className="size-7 rounded-kb-menu-item border border-kb-line bg-kb-sidebar text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-hover hover:text-kb-fg"
                      disabled={frozenInput || steering}
                    />
                  </DropdownMenuTrigger>
                </Tooltip>
                <DropdownMenuContent
                  align="start"
                  onCloseAutoFocus={event => {
                    if (picker || skillPicker) event.preventDefault();
                  }}
                >
                  <DropdownMenuItem
                    disabled={!!workflow || filesFull || !uploadController}
                    onSelect={() => fileInput.current?.click()}
                  >
                    <Paperclip aria-hidden />
                    上传本地文件
                    {filesFull && <small className="ml-auto text-kb-fg-muted">最多 {maxInputAssets} 个</small>}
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
                  <DropdownMenuItem disabled={!!workflow || !skillsApi} onSelect={() => setSkillPicker(true)}>
                    <Sparkles aria-hidden />
                    使用技能
                    {selectedSkills.length > 0 && (
                      <small className="ml-auto tabular-nums text-kb-fg-muted">
                        {selectedSkills.length}/{MAX_SELECTED_SKILLS}
                      </small>
                    )}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {skillsApi && !workflow && !steering && (
                <Tooltip
                  content={
                    selectedSkills.length > 0
                      ? `已挂载 ${selectedSkills.length}/${MAX_SELECTED_SKILLS} 个技能`
                      : '为本次任务挂载技能'
                  }
                >
                  <button
                    type="button"
                    aria-label="选择技能"
                    disabled={frozenInput}
                    onClick={() => setSkillPicker(true)}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-kb-menu-item border px-2 text-xs transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
                      selectedSkills.length > 0
                        ? 'border-kb-primary/25 bg-kb-tint font-medium text-kb-tint-fg hover:bg-kb-tint/85'
                        : 'border-transparent bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg',
                    )}
                  >
                    <Sparkles aria-hidden className="size-3.5 shrink-0" />
                    <span className="hidden @[360px]:inline">技能</span>
                    {selectedSkills.length > 0 && (
                      <span className="tabular-nums text-[11px]">
                        {selectedSkills.length}/{MAX_SELECTED_SKILLS}
                      </span>
                    )}
                  </button>
                </Tooltip>
              )}
            </div>
            <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
              {activeTask && !workflow && (
                <div
                  data-composer-send-mode-bar=""
                  role="group"
                  aria-label="发送方式"
                  className={cn(
                    'inline-flex h-7 shrink-0 items-center rounded-kb-menu-item border p-[2px] transition-colors duration-(--kb-dur-fast)',
                    steering ? 'border-kb-primary/35 bg-kb-tint/70' : 'border-kb-line bg-kb-sidebar',
                  )}
                >
                  <Tooltip content="发送后将在当前任务完成后执行">
                    <button
                      type="button"
                      aria-pressed={sendMode === 'queue'}
                      disabled={frozenInput}
                      onClick={() =>
                        persist(prev => ({
                          ...prev,
                          sendMode: 'queue',
                          options: { ...prev.options, steer: undefined },
                        }))
                      }
                      className={cn(
                        'inline-flex h-[22px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[4px] border-0 px-2 text-[11.5px] transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-9',
                        sendMode === 'queue'
                          ? 'bg-kb-surface font-medium text-kb-fg shadow-kb-card'
                          : 'bg-transparent text-kb-fg-muted hover:text-kb-fg',
                      )}
                    >
                      加入队列
                    </button>
                  </Tooltip>
                  <Tooltip content="发送后将调整当前任务方向">
                    <button
                      type="button"
                      aria-pressed={sendMode === 'steer'}
                      disabled={frozenInput}
                      onClick={() =>
                        persist(prev => ({
                          ...prev,
                          sendMode: 'steer',
                          options: { ...prev.options, steer: undefined },
                        }))
                      }
                      className={cn(
                        'inline-flex h-[22px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[4px] border-0 px-2 text-[11.5px] transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-9',
                        sendMode === 'steer'
                          ? 'bg-kb-surface font-medium text-kb-primary shadow-kb-card'
                          : 'bg-transparent text-kb-fg-muted hover:text-kb-fg',
                      )}
                    >
                      插入引导
                    </button>
                  </Tooltip>
                </div>
              )}
              {modelChoice ? (
                <AgentModelControl choice={modelChoice} disabled={frozenInput} align="end" />
              ) : (
                modelName && (
                  <Tooltip content="配置模型服务">
                    <a
                      href={resolveModelSettingsHref()}
                      aria-label="配置模型服务"
                      title="配置模型服务"
                      className="inline-flex h-7 max-w-36 items-center truncate rounded-kb-menu-item border border-kb-line bg-kb-sidebar px-2.5 text-xs text-kb-fg-muted no-underline hover:border-kb-line-strong hover:text-kb-fg"
                    >
                      {modelName}
                    </a>
                  </Tooltip>
                )
              )}
              <div className="flex shrink-0 items-center gap-1.5">
                {running && onStop && (
                  <Tooltip content="停止">
                    <IconButton
                      label="停止"
                      icon={<Square aria-hidden />}
                      size="sm"
                      className="size-7 rounded-kb-control bg-kb-danger-tint text-kb-danger hover:bg-kb-danger-tint/80 [&_svg]:size-3"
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
                    className={cn(
                      'size-7 rounded-kb-control transition-colors duration-(--kb-dur-fast)',
                      sendDisabled && 'bg-kb-subtle text-kb-fg-faint disabled:opacity-100',
                    )}
                    disabled={sendDisabled}
                  />
                </Tooltip>
              </div>
            </div>
          </div>
        </div>
        {incompatibleAttachments && (
          <p role="status" className="mt-1.5 px-1 text-[11.5px] text-kb-warning">
            引导当前任务不能新增材料，请切换为「加入队列」，或移除新增内容。
          </p>
        )}
        {skillPicker && skillsApi && (
          <SkillPickerPopover
            items={skillCatalog.data ?? []}
            loading={skillCatalog.isLoading}
            failed={skillCatalog.isError && !skillCatalog.data}
            onRetry={() => void skillCatalog.refetch()}
            selected={selectedSkills}
            onChange={updateSelectedSkills}
            onClose={() => setSkillPicker(false)}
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
            <Button size="sm" onClick={() => persist(prev => prev)}>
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
        {articleTargetSource && onSearch && onLoadTargetDocument && (
          <AttachmentPicker
            kind="article-target"
            search={onSearch}
            loadSelection={async (id, signal) => {
              const target = await onLoadTargetDocument(id, signal);
              if (target.id !== id || !Number.isSafeInteger(target.revision) || target.revision < 1) {
                throw new Error('目标文章修订无效。');
              }
              return target;
            }}
            onAdd={item => {
              if (item.revision === undefined) return;
              selectArticleDraft(articleTargetSource, {
                request: { kind: 'insert', documentId: item.id, baseRevision: item.revision },
                title: item.title || '未命名文章',
              });
              setArticleTargetSource(undefined);
            }}
            onClose={() => setArticleTargetSource(undefined)}
            onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
          />
        )}
      </form>
    </TooltipProvider>
  );
}
