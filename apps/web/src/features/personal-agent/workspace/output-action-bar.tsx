import { BookmarkPlus, Check, Copy, Download, Ellipsis, FilePenLine, FilePlus2, FileUp, RotateCcw } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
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
  compact = false,
  approvalMode = 'default',
  output,
  loaded,
  onArticleAction,
  onModifyOutput,
}: {
  compact?: boolean;
  approvalMode?: 'default' | 'bypass' | undefined;
  output: WorkspaceOutputItem | DownloadableCanvasItem;
  loaded: PreviewLoadedPayload | null;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onModifyOutput?: ((output: WorkspaceOutputItem, rework?: boolean) => void) | undefined;
}) {
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState('');
  const afterMenu = useRef<(() => void) | undefined>(undefined);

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

  function afterMenuClose(event: Event) {
    const next = afterMenu.current;
    if (!next) return;
    event.preventDefault();
    afterMenu.current = undefined;
    next();
  }

  const modifyItems = canModifyOutput && onModifyOutput && 'taskId' in output && (
    <>
      <DropdownMenuItem
        onSelect={() => {
          afterMenu.current = () => onModifyOutput(output, false);
        }}
      >
        <FilePenLine aria-hidden />
        基于此版继续修改
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          afterMenu.current = () => onModifyOutput(output, true);
        }}
      >
        <RotateCcw aria-hidden />
        质量返工重写
      </DropdownMenuItem>
    </>
  );
  const bypass = approvalMode === 'bypass';
  const articleItems = canWriteArticle && onArticleAction && 'taskId' in output && (
    <>
      <DropdownMenuItem
        onSelect={() => {
          afterMenu.current = () => onArticleAction('create', output);
        }}
      >
        <FilePlus2 aria-hidden className="mt-0.5 self-start" />
        <span className="flex flex-col">
          <span>生成新文章</span>
          <span className="text-[11px] text-kb-fg-muted">
            {bypass ? 'Bypass 模式 · 自动写入' : '生成后审阅确认'}
          </span>
        </span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          afterMenu.current = () => onArticleAction('insert', output);
        }}
      >
        <FileUp aria-hidden className="mt-0.5 self-start" />
        <span className="flex flex-col">
          <span>插入到已有文章…</span>
          <span className="text-[11px] text-kb-fg-muted">
            {bypass ? '选择目标 · Bypass 自动写入' : '选择目标 · 生成后确认'}
          </span>
        </span>
      </DropdownMenuItem>
    </>
  );
  const skill = 'taskId' in output && canSaveOutputSkill(output) ? output : null;
  function compactMenu(openSkill?: () => void): ReactNode {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11" aria-label="更多产物操作">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="[&_[role=menuitem]]:min-h-11" onCloseAutoFocus={afterMenuClose}>
          <DropdownMenuItem onSelect={() => void handleCopy()}>
            <Copy aria-hidden />
            {loaded?.text ? '复制内容' : '复制路径'}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={downloading} onSelect={() => void handleDownload()}>
            <Download aria-hidden />
            下载文件
          </DropdownMenuItem>
          {modifyItems}
          {articleItems}
          {openSkill && (
            <DropdownMenuItem
              onSelect={() => {
                afterMenu.current = openSkill;
              }}
            >
              <BookmarkPlus aria-hidden />
              保存为技能
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div aria-label="产物操作" className="flex shrink-0 items-center gap-0.5">
      {status && (
        <span
          role="status"
          className="sr-only @[600px]:not-sr-only @[600px]:mr-1 @[600px]:text-[11.5px] @[600px]:text-kb-fg-muted"
        >
          {status}
        </span>
      )}
      {compact ? (
        skill ? (
          <SaveOutputSkill
            key={skill.assetId}
            output={skill}
            onSaved={() => setStatus('已保存技能')}
            renderTrigger={compactMenu}
          />
        ) : (
          compactMenu()
        )
      ) : (
        <>
          {modifyItems && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  title="修改这版"
                  size="sm"
                  variant="ghost"
                  className="size-7 px-0 @[600px]:w-auto @[600px]:px-2"
                >
                  <FilePenLine aria-hidden />
                  <span className="sr-only @[600px]:not-sr-only">修改这版</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={afterMenuClose}>
                {modifyItems}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {articleItems && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  title="写入文章"
                  size="sm"
                  variant="ghost"
                  className="size-7 px-0 @[600px]:w-auto @[600px]:px-2"
                >
                  <FilePlus2 aria-hidden />
                  <span className="sr-only @[600px]:not-sr-only">写入文章</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={afterMenuClose}>
                {articleItems}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="复制" onClick={() => void handleCopy()}>
                {copied ? <Check aria-hidden className="text-kb-success" /> : <Copy aria-hidden />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{copied ? '已复制' : loaded?.text ? '复制内容' : '复制路径'}</TooltipContent>
          </Tooltip>
          {skill && <SaveOutputSkill key={skill.assetId} output={skill} onSaved={() => setStatus('已保存技能')} />}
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
        </>
      )}
    </div>
  );
}
