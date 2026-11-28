import type { BackendComponents } from '@dontskb/api-client';
import {
  type ClipboardEvent,
  type DragEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AssetApi } from '../../assets/asset-api';
import { AssetUploadController, type AssetUploadSnapshot } from '../../assets/asset-upload-controller';
import type { AgentDraft } from './agent-draft-storage';
import type { Attachment } from './attachment-picker';
import type { ComposerInputAsset } from './file-upload-bar';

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

function mergeExecutionInputs(
  current: ExecutionInputs | undefined,
  patch: Partial<ExecutionInputs>,
): ExecutionInputs | undefined {
  const next: ExecutionInputs = { ...current, ...patch };
  if (!next.inputAssetIds?.length) delete next.inputAssetIds;
  return next.inputAssetIds?.length ? next : undefined;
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

export function useComposerAttachments({
  assetApi,
  draftRef,
  persist,
  focusInput,
  contexts,
  full,
  frozenInput,
  blocked,
  maxInputAssets,
  maxFileBytes,
}: {
  assetApi: AssetApi | undefined;
  draftRef: RefObject<AgentDraft>;
  persist: (update: (draft: AgentDraft) => AgentDraft) => boolean;
  focusInput: () => void;
  contexts: Attachment[];
  full: boolean;
  frozenInput: boolean;
  blocked: boolean;
  maxInputAssets: number;
  maxFileBytes: number;
}) {
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'file' | 'document' | null>(null);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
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
  const resetAttachments = useCallback(() => {
    setAttachmentError(null);
    dragDepth.current = 0;
    setDragMode(null);
    for (const pendingUpload of uploadController?.all() ?? []) {
      uploadController?.remove(pendingUpload.id);
    }
  }, [uploadController]);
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
    if (!uploadController || blocked) return;
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setAttachmentError(null);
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
    if (errors.length) setAttachmentError(errors[0]!);
  }
  function handleDragEnter(event: DragEvent<HTMLFormElement>) {
    if (blocked) return;
    const types = dataTransferTypes(event.dataTransfer);
    const isDocument = types.includes(DONTSKB_DOCUMENT_DRAG_MIME);
    const isFiles = Boolean(uploadController) && types.includes('Files');
    if (!isDocument && !isFiles) return;
    event.preventDefault();
    dragDepth.current++;
    setDragMode(isDocument ? 'document' : 'file');
  }
  function handleDragOver(event: DragEvent<HTMLFormElement>) {
    if (blocked) return;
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
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractClipboardFiles(event.clipboardData);
    if (!files.length) return;
    if (!uploadController || blocked) return;
    event.preventDefault();
    startFileUploads(files);
  }
  function handleDrop(event: DragEvent<HTMLFormElement>) {
    dragDepth.current = 0;
    setDragMode(null);
    if (blocked) return;
    const draggedDoc = parseDraggedDocument(event.dataTransfer);
    if (draggedDoc) {
      event.preventDefault();
      setAttachmentError(null);
      if (contexts.some(item => item.id === draggedDoc.id)) {
        focusInput();
        return;
      }
      if (full) {
        setAttachmentError('最多挂载 5 个页面或收集卡片。');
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
      focusInput();
      return;
    }
    if (!uploadController) return;
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    startFileUploads(event.dataTransfer.files);
  }
  return {
    attachmentError,
    setAttachmentError,
    dragMode,
    fileInput,
    pendingUploads,
    canUpload: uploadController !== null,
    resetAttachments,
    removeUploadedFile,
    startFileUploads,
    retryPendingUpload: (id: string) => uploadController?.retry(id),
    removePendingUpload: (id: string) => uploadController?.remove(id),
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handlePaste,
    handleDrop,
  };
}
