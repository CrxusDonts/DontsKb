import type { BackendComponents } from '@dontskb/api-client';
import { FileText, Inbox, Layers, RotateCcw, Sparkles, TextQuote, X } from 'lucide-react';
import { Button } from '../cuelark/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { AgentInternalLink } from '../navigation';
import type { AgentDocumentWorkflow } from '../conversation/agent-selection';
import type {
  AgentDraft,
  DocumentDraftSelection,
  OutputContext,
  TargetRefMeta,
} from './agent-draft-storage';
import type { AssetUploadSnapshot } from '../../assets/asset-upload-controller';
import type { Attachment } from './attachment-picker';
import { ComposerFileChips } from './file-upload-bar';

function ComposerAttachmentChip({
  item,
  kind,
  frozenInput,
  onRemove,
}: {
  item: Attachment;
  kind: 'page' | 'capture';
  frozenInput: boolean;
  onRemove: (item: Attachment, kind: 'page' | 'capture') => void;
}) {
  const Icon = kind === 'page' ? FileText : Inbox;
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-subtle pl-2 pr-1 text-xs text-kb-fg">
      <Icon aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
      <AgentInternalLink
        className="max-w-44 truncate text-kb-fg no-underline hover:underline"
        href={`/${kind === 'page' ? 'documents' : 'captures'}/${encodeURIComponent(item.id)}`}
        aria-label={`查看当前${kind === 'page' ? '文章' : '收集项'} ${item.title}`}
      >
        {item.title}
      </AgentInternalLink>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`${kind === 'page' ? '移除上下文' : '移除卡片'} ${item.title}`}
            className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
            disabled={frozenInput}
            onClick={() => onRemove(item, kind)}
          >
            <X aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>移除附件</TooltipContent>
      </Tooltip>
    </span>
  );
}

export function ComposerContextArea({
  workflow,
  currentDocument,
  currentCapture,
  contexts,
  captures,
  inputAssets,
  pendingUploads,
  selectedSkills,
  outputContext,
  documentDraft,
  targetRef,
  targetRefMeta,
  isRework,
  selection,
  frozenInput,
  full,
  canSelectArticleTarget,
  onQuickAttach,
  onClearWorkflow,
  onClearOutputContext,
  onOpenArticleTargetPicker,
  onClearDocumentDraft,
  onToggleRework,
  onClearTargetRef,
  onRemoveAttachment,
  onClearSelection,
  onRemoveSkill,
  onRemoveUploadedFile,
  onRetryPendingUpload,
  onRemovePendingUpload,
}: {
  workflow?: AgentDocumentWorkflow | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  contexts: readonly Attachment[];
  captures: readonly Attachment[];
  inputAssets: NonNullable<AgentDraft['inputAssets']>;
  pendingUploads: readonly AssetUploadSnapshot[];
  selectedSkills: NonNullable<AgentDraft['selectedSkills']>;
  outputContext?: OutputContext | undefined;
  documentDraft?: DocumentDraftSelection | undefined;
  targetRef?: BackendComponents['schemas']['AgentWorkRef'] | undefined;
  targetRefMeta?: TargetRefMeta | undefined;
  isRework: boolean;
  selection?: AgentDraft['selection'] | undefined;
  frozenInput: boolean;
  full: boolean;
  canSelectArticleTarget: boolean;
  onQuickAttach: (kind: 'page' | 'capture', item: Attachment) => void;
  onClearWorkflow: () => void;
  onClearOutputContext: () => void;
  onOpenArticleTargetPicker: (source: OutputContext) => void;
  onClearDocumentDraft: () => void;
  onToggleRework: () => void;
  onClearTargetRef: () => void;
  onRemoveAttachment: (item: Attachment, kind: 'page' | 'capture') => void;
  onClearSelection: () => void;
  onRemoveSkill: (id: string) => void;
  onRemoveUploadedFile: (assetId: string) => void;
  onRetryPendingUpload: (uploadId: string) => void;
  onRemovePendingUpload: (uploadId: string) => void;
}) {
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
    !!selection;

  return (
    <>
      {(workflow || hasQuickAttach) && (
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-2.5 pb-0.5 text-xs text-kb-fg-muted">
          {workflow && (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-kb-fg">
                <Sparkles aria-hidden className="size-3.5 text-kb-accent" />
                {workflow.type === 'organize_capture' ? '按卡片生成文章' : '修改选定图表'}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="移除任务目标"
                className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                disabled={frozenInput}
                onClick={onClearWorkflow}
              >
                <X aria-hidden />
              </Button>
            </>
          )}
          {!workflow && currentDocument && !contexts.some(item => item.id === currentDocument.id) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 max-w-full gap-1.5 rounded-full border-0 bg-kb-subtle/80 px-2.5 text-[11.5px] font-normal text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg"
              disabled={frozenInput || full}
              onClick={() => onQuickAttach('page', currentDocument)}
            >
              <FileText aria-hidden className="size-3 shrink-0 text-kb-accent" />
              附加当前文章
            </Button>
          )}
          {!workflow && currentCapture && !captures.some(item => item.id === currentCapture.id) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 max-w-full gap-1.5 rounded-full border-0 bg-kb-subtle/80 px-2.5 text-[11.5px] font-normal text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg"
              disabled={frozenInput || full}
              onClick={() => onQuickAttach('capture', currentCapture)}
            >
              <Inbox aria-hidden className="size-3 shrink-0 text-kb-accent" />
              附加当前卡片
            </Button>
          )}
        </div>
      )}
      {hasAttachedContext && (
        <div aria-label="已附加上下文" className="flex flex-wrap gap-1.5 px-3.5 pt-2.5 pb-0.5">
          {outputContext && (
            <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-subtle pl-2 pr-1 text-xs text-kb-fg">
              <Layers aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
              <span className="min-w-0 max-w-44 truncate" title={outputContext.ref.relativePath ?? outputContext.title}>
                {outputContext.title}
              </span>
              <span className="shrink-0 text-kb-fg-muted"> · v{outputContext.ref.version}</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`移除源文件 ${outputContext.title}`}
                    className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                    disabled={frozenInput}
                    onClick={onClearOutputContext}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{documentDraft ? '移除源文件和文章目标' : '移除源文件'}</TooltipContent>
              </Tooltip>
            </span>
          )}
          {documentDraft && (
            <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg">
              <FileText aria-hidden className="size-3.5 shrink-0" />
              {documentDraft.request.kind === 'insert' ? (
                <>
                  <button
                    type="button"
                    aria-label={`重新选择目标文章 ${documentDraft.title}`}
                    title={documentDraft.title}
                    className="min-w-0 max-w-44 cursor-pointer truncate hover:underline disabled:cursor-default"
                    disabled={frozenInput || !outputContext || !canSelectArticleTarget}
                    onClick={() => {
                      if (outputContext) onOpenArticleTargetPicker(outputContext);
                    }}
                  >
                    插入《{documentDraft.title}》
                  </button>
                  <span className="shrink-0 text-kb-fg-muted">第 {documentDraft.request.baseRevision} 版</span>
                </>
              ) : (
                <span>新建文章</span>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="移除文章目标"
                    className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                    disabled={frozenInput}
                    onClick={onClearDocumentDraft}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>移除文章目标</TooltipContent>
              </Tooltip>
            </span>
          )}
          {targetRef && (
            <span
              data-slot="composer-target-ref-chip"
              className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg"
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
                onClick={onToggleRework}
                className="shrink-0 cursor-pointer rounded border-0 bg-kb-surface/85 px-1.5 py-0.5 text-[10.5px] font-medium text-kb-tint-fg shadow-kb-card transition-colors hover:bg-kb-surface disabled:pointer-events-none disabled:opacity-50"
              >
                {isRework ? '改为修改' : '标记返工'}
              </button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="取消修改目标"
                    className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                    disabled={frozenInput}
                    onClick={onClearTargetRef}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>取消修改目标</TooltipContent>
              </Tooltip>
            </span>
          )}
          {contexts.map(item => (
            <ComposerAttachmentChip
              key={`page:${item.id}`}
              item={item}
              kind="page"
              frozenInput={frozenInput}
              onRemove={onRemoveAttachment}
            />
          ))}
          {selection && (
            <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-subtle pl-2 pr-1 text-xs text-kb-fg">
              <TextQuote aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
              <span className="min-w-0 truncate">
                选区 · {Array.from(selection.text).slice(0, 40).join('')}
                {Array.from(selection.text).length > 40 ? '…' : ''}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="移除选区"
                    className="size-5 rounded-md text-kb-fg-muted hover:text-kb-fg [&_svg]:size-3"
                    disabled={frozenInput}
                    onClick={onClearSelection}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>移除选区</TooltipContent>
              </Tooltip>
            </span>
          )}
          {captures.map(item => (
            <ComposerAttachmentChip
              key={`capture:${item.id}`}
              item={item}
              kind="capture"
              frozenInput={frozenInput}
              onRemove={onRemoveAttachment}
            />
          ))}
          {selectedSkills.map(skill => (
            <span
              key={`skill:${skill.id}`}
              className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kb-menu-item bg-kb-tint pl-2 pr-1 text-xs font-medium text-kb-tint-fg"
            >
              <Sparkles aria-hidden className="size-3.5 shrink-0" />
              <span className="min-w-0 max-w-44 truncate">{skill.name}</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`移除技能 ${skill.name}`}
                    className="size-5 rounded-md text-kb-tint-fg/80 hover:text-kb-tint-fg [&_svg]:size-3"
                    disabled={frozenInput}
                    onClick={() => onRemoveSkill(skill.id)}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>移除技能</TooltipContent>
              </Tooltip>
            </span>
          ))}
          <ComposerFileChips
            uploaded={inputAssets}
            pending={[...pendingUploads]}
            disabled={frozenInput}
            onRemoveUploaded={onRemoveUploadedFile}
            onRetryPending={onRetryPendingUpload}
            onRemovePending={onRemovePendingUpload}
          />
        </div>
      )}
    </>
  );
}

export function ComposerStatusNotices({
  attachmentError,
  adjustmentTooLong,
  selectionError,
  hasWorkflowStarter,
  storageError,
  onRetrySaveDraft,
}: {
  attachmentError: string | null;
  adjustmentTooLong: boolean;
  selectionError: boolean;
  hasWorkflowStarter: boolean;
  storageError: boolean;
  onRetrySaveDraft: () => void;
}) {
  return (
    <>
      {attachmentError && (
        <p role="alert" className="mt-2 text-xs text-kb-danger">
          {attachmentError}
        </p>
      )}
      {adjustmentTooLong && (
        <p role="alert" className="mt-2 text-xs text-kb-warning">
          调整要求会超过 18,000 字符上限，请缩短草稿。原稿已保留。
        </p>
      )}
      {selectionError && (
        <p role="alert" className="mt-2 text-xs text-kb-warning">
          {hasWorkflowStarter
            ? '请先移除其他材料，再开始处理当前目标。'
            : '最多 5 个页面或收集卡片，请移除一个后再附加选区。'}
        </p>
      )}
      {storageError && (
        <div role="alert" className="mt-2 text-xs text-kb-danger">
          草稿尚未保存到本机。
          <Button size="sm" onClick={onRetrySaveDraft}>
            重试保存草稿
          </Button>
        </div>
      )}
    </>
  );
}
