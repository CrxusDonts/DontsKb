import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Copy, Download, Ellipsis, FilePlus2, FileUp, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CodeArtifact, CodeArtifactApi } from '../code/code-artifact-api';
import { CodeSkillPublisher } from '../code/code-skill-publisher';
import { downloadAssetById, triggerBytesDownload } from './previewers/file-loader';
import type { PreviewLoadedPayload } from './previewers/preview-router';
import type { WorkspaceOutputItem } from './workspace-types';

export function OutputActionBar({
  output,
  loaded,
  codeApi,
  approvalScope,
  onArticleAction,
  onPromoteSkill,
}: {
  output: WorkspaceOutputItem;
  loaded: PreviewLoadedPayload | null;
  codeApi?: CodeArtifactApi | undefined;
  approvalScope?: string | undefined;
  onArticleAction?: ((mode: 'create' | 'insert', output: WorkspaceOutputItem) => void) | undefined;
  onPromoteSkill?: ((output: WorkspaceOutputItem) => Promise<CodeArtifact | null>) | undefined;
}) {
  const [downloading, setDownloading] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [status, setStatus] = useState('');
  const [publishArtifact, setPublishArtifact] = useState<CodeArtifact | null>(null);

  useEffect(() => {
    setStatus('');
  }, [output.id]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 2500);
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
      setStatus(loaded?.text ? '已复制内容' : '已复制路径');
    } catch {
      setStatus('复制失败，请重试');
    }
  }

  async function handleOpenSkillPublisher() {
    if (output.codeArtifact) {
      setPublishArtifact(output.codeArtifact);
      return;
    }
    if (!onPromoteSkill || promoting) return;
    setPromoting(true);
    setStatus('');
    try {
      const artifact = await onPromoteSkill(output);
      if (artifact) setPublishArtifact(artifact);
      else setStatus('未能将此产物固化为技能代码');
    } catch {
      setStatus('固化代码作品失败，请重试');
    } finally {
      setPromoting(false);
    }
  }

  const canPublishSkill = !!codeApi && !!approvalScope && (!!output.codeArtifact || !!onPromoteSkill);

  return (
    <TooltipProvider>
      <div
        aria-label="产物操作"
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-kb-line bg-kb-surface px-3 py-2"
      >
        <Button size="sm" variant="secondary" disabled={downloading} onClick={() => void handleDownload()}>
          <Download aria-hidden />
          下载
        </Button>

        {onArticleAction && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="primary">
                <FilePlus2 aria-hidden />
                写入文章
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => onArticleAction('create', output)}>
                <FilePlus2 aria-hidden />
                作为新文章草稿（进入审批）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onArticleAction('insert', output)}>
                <FileUp aria-hidden />
                插入到已有文章（进入审批）
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <DropdownMenu>
          <Tooltip content="更多产物操作">
            <DropdownMenuTrigger asChild>
              <IconButton
                size="sm"
                label="更多产物操作"
                icon={<Ellipsis aria-hidden />}
                disabled={promoting}
              />
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void handleCopy()}>
              <Copy aria-hidden />
              {loaded?.text ? '复制文本内容' : '复制工作区路径'}
            </DropdownMenuItem>
            {canPublishSkill && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={promoting} onSelect={() => void handleOpenSkillPublisher()}>
                  <Sparkles aria-hidden />
                  {promoting ? '正在准备技能…' : '另存为可复用技能'}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {status && (
          <span role="status" className="ml-auto text-xs text-kb-fg-muted">
            {status}
          </span>
        )}

        {publishArtifact && codeApi && approvalScope && (
          <CodeSkillPublisher
            artifact={publishArtifact}
            api={codeApi}
            scope={approvalScope}
            close={() => setPublishArtifact(null)}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
