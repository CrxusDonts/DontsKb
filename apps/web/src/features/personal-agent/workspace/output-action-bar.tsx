import { Button } from '../cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Tooltip, TooltipTrigger, TooltipContent } from '../cuelark/tooltip';
import { Check, Copy, Download, FilePenLine, FilePlus2, FileUp, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { downloadAssetById, triggerBytesDownload } from './previewers/file-loader';
import type { PreviewLoadedPayload } from './previewers/preview-router';
import { canSaveOutputSkill, SaveOutputSkill } from './save-output-skill';
import type { WorkspaceOutputItem } from './workspace-types';

export interface DownloadableCanvasItem {
  id: string;
  assetId: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256?: string | null | undefined;
  workspacePath: string;
}

export function OutputActionBar({
  output,
  loaded,
  onArticleAction,
  onModifyOutput,
}: {
  output: WorkspaceOutputItem | DownloadableCanvasItem;
  loaded: PreviewLoadedPayload | null;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onModifyOutput?: ((output: WorkspaceOutputItem, rework?: boolean) => void) | undefined;
}) {
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState('');
  const pendingArticleAction = useRef<{ mode: 'create' | 'insert'; output: WorkspaceOutputItem } | undefined>(
    undefined,
  );

  useEffect(() => {
    setStatus('');
    setCopied(false);
  }, [output.id]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => {
      setStatus('');
      setCopied(false);
    }, 2500);
    return () => clearTimeout(timer);
  }, [status]);

  async function handleDownload() {
    if (downloading) return;
    setDownloading(true);
    setStatus('');
    try {
      if (loaded?.bytes) {
        triggerBytesDownload(loaded.bytes, output.fileName);
      } else {
        await downloadAssetById({
          assetId: output.assetId,
          fileName: output.fileName,
          contentType: output.contentType,
          size: output.size,
          sha256: output.sha256,
        });
      }
    } catch {
      setStatus('下载失败，请重试');
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopy() {
    const content = loaded?.text ?? output.workspacePath;
    try {
      await navigator.clipboard?.writeText(content);
      setCopied(true);
      setStatus(loaded?.text ? '已复制内容' : '已复制路径');
    } catch {
      setCopied(false);
      setStatus('复制失败，请重试');
    }
  }

  const canWriteArticle = Boolean(onArticleAction && 'taskId' in output);
  const canModifyOutput = Boolean(onModifyOutput && 'taskId' in output);

  function selectArticleAction(mode: 'create' | 'insert') {
    if ('taskId' in output) pendingArticleAction.current = { mode, output };
  }

  return (
    <>
      <div aria-label="产物操作" className="flex shrink-0 items-center gap-0.5">
        {status && (
          <span
            role="status"
            className="sr-only @[600px]:not-sr-only @[600px]:mr-1 @[600px]:text-[11.5px] @[600px]:text-kb-fg-muted"
          >
            {status}
          </span>
        )}

        {canModifyOutput && onModifyOutput && 'taskId' in output && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                title="修改这版"
                size="sm"
                variant="ghost"
                className="size-7 gap-1 rounded-kb-menu-item px-0 text-xs text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg @[600px]:w-auto @[600px]:px-2"
              >
                <FilePenLine aria-hidden className="size-3.5" />
                <span className="sr-only @[600px]:not-sr-only">修改这版</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onModifyOutput(output, false)}>
                <FilePenLine aria-hidden />
                基于此版继续修改
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onModifyOutput(output, true)}>
                <RotateCcw aria-hidden />
                质量返工重写
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {canWriteArticle && onArticleAction && 'taskId' in output && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                title="写入文章"
                size="sm"
                variant="ghost"
                className="size-7 gap-1 rounded-kb-menu-item px-0 text-xs text-kb-fg hover:bg-kb-hover @[600px]:w-auto @[600px]:px-2"
              >
                <FilePlus2 aria-hidden className="size-3.5" />
                <span className="sr-only @[600px]:not-sr-only">写入文章</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={event => {
                const action = pendingArticleAction.current;
                if (!action) return;
                pendingArticleAction.current = undefined;
                event.preventDefault();
                onArticleAction(action.mode, action.output);
              }}
            >
              <DropdownMenuItem onSelect={() => selectArticleAction('create')}>
                <FilePlus2 aria-hidden />
                作为新文章草稿（进入审批）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => selectArticleAction('insert')}>
                <FileUp aria-hidden />
                插入到已有文章（进入审批）
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="复制" onClick={() => void handleCopy()}>
              copied ? <Check aria-hidden className="text-kb-success" /> : <Copy aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copied ? '已复制' : loaded?.text ? '复制内容' : '复制路径'}</TooltipContent>
        </Tooltip>

        {'taskId' in output && canSaveOutputSkill(output) && (
          <SaveOutputSkill
            key={`${output.id}:${output.assetId}:${output.sha256}`}
            output={output}
            onSaved={() => setStatus('已保存技能')}
          />
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="下载"
              disabled={downloading}
              onClick={() => void handleDownload()}
            >
              <Download aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>下载</TooltipContent>
        </Tooltip>
      </div>
    </>
  );
}
