import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { File, FileSpreadsheet, FileText, Image as ImageIcon, Paperclip } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import {
  hasMaterialCardContent,
  type MaterialCard,
  MaterialCardView,
  materialCardIcon,
} from '../messages/material-viewer';
import type { PersonalAgentApi } from '../personal-agent-api';
import { detectPreviewKind } from './previewers/file-loader';
import { PreviewRouter } from './previewers/preview-router';
import type { WorkspaceInputAssetItem, WorkspaceMaterialItem } from './workspace-types';

type SelectedInput =
  | { kind: 'asset'; item: WorkspaceInputAssetItem }
  | { kind: 'material'; item: WorkspaceMaterialItem };

function assetIcon(item: WorkspaceInputAssetItem) {
  const kind = detectPreviewKind(item.fileName, item.contentType);
  if (kind === 'image' || kind === 'svg') return ImageIcon;
  if (kind === 'csv') return FileSpreadsheet;
  if (kind === 'markdown' || kind === 'html' || kind === 'code') return FileText;
  return File;
}

export function InlineMaterialPreview({
  taskId,
  material,
  readMaterial,
}: {
  taskId: string;
  material: WorkspaceMaterialItem;
  readMaterial?: PersonalAgentApi['material'] | undefined;
}) {
  const [text, setText] = useState<string | null>(null);
  const [pageCard, setPageCard] = useState<MaterialCard | null>(material.card ?? null);
  const [nextOffset, setNextOffset] = useState<number | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    setPageCard(material.card ?? null);
    if (!readMaterial) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setText(null);
    setNextOffset(undefined);
    void readMaterial(taskId, material.id, 0, controller.signal)
      .then(page => {
        if (controller.signal.aborted) return;
        setText(page.text);
        setPageCard(page.card ?? page.material.card ?? material.card ?? null);
        setNextOffset(page.nextOffset);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [taskId, material.id, material.card, readMaterial]);

  async function loadMore() {
    if (!readMaterial || nextOffset === undefined || loading) return;
    setLoading(true);
    try {
      const page = await readMaterial(taskId, material.id, nextOffset);
      setText(prev => (prev ?? '') + page.text);
      setPageCard(prev => page.card ?? page.material.card ?? prev);
      setNextOffset(page.nextOffset);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  const card = pageCard ?? material.card ?? null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 rounded-kb-surface bg-kb-surface p-4 shadow-kb-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kb-line/70 pb-2 text-xs">
        <span className="min-w-0 truncate font-medium text-kb-fg">{material.title}</span>
        <span className="shrink-0 text-kb-fg-faint">冻结版本 v{material.revision}</span>
      </div>
      {loading && text === null ? (
        <div role="status" aria-label="正在读取材料" className="space-y-2 py-2">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-2/3" />
          <span className="sr-only">正在读取材料…</span>
        </div>
      ) : error && text === null ? (
        <p role="alert" className="text-xs text-kb-danger">
          无法加载材料内容。
        </p>
      ) : hasMaterialCardContent(card) ? (
        <MaterialCardView card={card} rawText={text ?? ''} hasMore={nextOffset !== undefined} />
      ) : (
        <pre className="m-0 min-h-32 flex-1 overflow-auto whitespace-pre-wrap break-words font-kb-ui text-xs leading-6 text-kb-fg">
          {text || '暂无可显示的文本摘录。'}
        </pre>
      )}
      {nextOffset !== undefined && (
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => void loadMore()}>
          {loading ? '正在加载…' : '加载更多内容'}
        </Button>
      )}
    </div>
  );
}

export function InputsTab({
  taskId,
  inputAssets,
  materials,
  readMaterial,
}: {
  taskId: string;
  inputAssets: WorkspaceInputAssetItem[];
  materials: WorkspaceMaterialItem[];
  readMaterial?: PersonalAgentApi['material'] | undefined;
}) {
  const [selected, setSelected] = useState<SelectedInput | null>(() => {
    if (inputAssets[0]) return { kind: 'asset', item: inputAssets[0] };
    if (materials[0]) return { kind: 'material', item: materials[0] };
    return null;
  });

  const activeSelected =
    selected?.kind === 'asset'
      ? inputAssets.some(item => item.assetId === selected.item.assetId)
        ? selected
        : inputAssets[0]
          ? ({ kind: 'asset', item: inputAssets[0] } as const)
          : materials[0]
            ? ({ kind: 'material', item: materials[0] } as const)
            : null
      : selected?.kind === 'material'
        ? materials.some(item => item.id === selected.item.id)
          ? selected
          : inputAssets[0]
            ? ({ kind: 'asset', item: inputAssets[0] } as const)
            : materials[0]
              ? ({ kind: 'material', item: materials[0] } as const)
              : null
        : inputAssets[0]
          ? ({ kind: 'asset', item: inputAssets[0] } as const)
          : materials[0]
            ? ({ kind: 'material', item: materials[0] } as const)
            : null;

  const docMaterials = materials.filter(item => !!item.documentId);
  const captureMaterials = materials.filter(item => !!item.captureId);
  const externalMaterials = materials.filter(item => !item.documentId && !item.captureId);

  if (inputAssets.length === 0 && materials.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-72 rounded-kb-card border border-kb-line bg-kb-subtle p-5 text-center">
          <Paperclip aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
          <h3 className="m-0 text-[13px] font-medium text-kb-fg">本次任务未挂载输入材料</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
            拖拽本地文件到输入框，或通过「+」挂载文章与收集卡片，任务读取的材料会固定在这里。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
      <div className="max-h-56 min-w-0 shrink-0 space-y-3 overflow-y-auto border-b border-kb-line bg-kb-panel px-4 py-3">
        {inputAssets.length > 0 && (
          <section aria-label="本地上传文件" className="space-y-1.5">
            <h3 className="m-0 text-[11px] font-medium text-kb-fg-faint">本地上传文件（{inputAssets.length}）</h3>
            <ul className="m-0 list-none space-y-1 p-0">
              {inputAssets.map(item => {
                const Icon = assetIcon(item);
                const isSelected = activeSelected?.kind === 'asset' && activeSelected.item.assetId === item.assetId;
                return (
                  <li key={item.assetId}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelected({ kind: 'asset', item })}
                      className={`flex w-full cursor-pointer items-center gap-2 rounded-kb-control border px-2.5 py-1.5 text-left text-xs transition-colors pointer-coarse:min-h-11 ${
                        isSelected
                          ? 'border-kb-primary/30 bg-kb-tint text-kb-tint-fg'
                          : 'border-kb-line bg-kb-surface text-kb-fg hover:border-kb-line-strong hover:bg-kb-sidebar'
                      }`}
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate font-medium">{item.fileName}</span>
                      <span className="shrink-0 tabular-nums text-kb-fg-faint">{formatAssetSize(item.size)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {docMaterials.length > 0 && (
          <section aria-label="关联文章" className="space-y-1.5">
            <h3 className="m-0 text-[11px] font-medium text-kb-fg-faint">关联文章（{docMaterials.length}）</h3>
            <ul className="m-0 list-none space-y-1 p-0">
              {docMaterials.map(item => {
                const Icon = materialCardIcon(item);
                const isSelected = activeSelected?.kind === 'material' && activeSelected.item.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelected({ kind: 'material', item })}
                      className={`flex w-full cursor-pointer items-center gap-2 rounded-kb-control border px-2.5 py-1.5 text-left text-xs transition-colors pointer-coarse:min-h-11 ${
                        isSelected
                          ? 'border-kb-primary/30 bg-kb-tint text-kb-tint-fg'
                          : 'border-kb-line bg-kb-surface text-kb-fg hover:border-kb-line-strong hover:bg-kb-sidebar'
                      }`}
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="shrink-0 text-kb-fg-faint">v{item.revision}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(captureMaterials.length > 0 || externalMaterials.length > 0) && (
          <section aria-label="收集卡片与外部材料" className="space-y-1.5">
            <h3 className="m-0 text-[11px] font-medium text-kb-fg-faint">
              收集卡片与来源（{captureMaterials.length + externalMaterials.length}）
            </h3>
            <ul className="m-0 list-none space-y-1 p-0">
              {[...captureMaterials, ...externalMaterials].map(item => {
                const Icon = materialCardIcon(item);
                const isSelected = activeSelected?.kind === 'material' && activeSelected.item.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelected({ kind: 'material', item })}
                      className={`flex w-full cursor-pointer items-center gap-2 rounded-kb-control border px-2.5 py-1.5 text-left text-xs transition-colors pointer-coarse:min-h-11 ${
                        isSelected
                          ? 'border-kb-primary/30 bg-kb-tint text-kb-tint-fg'
                          : 'border-kb-line bg-kb-surface text-kb-fg hover:border-kb-line-strong hover:bg-kb-sidebar'
                      }`}
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="shrink-0 text-kb-fg-faint">v{item.revision}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-kb-panel px-4 py-3">
        {activeSelected?.kind === 'asset' ? (
          <PreviewRouter
            key={activeSelected.item.assetId}
            asset={{
              assetId: activeSelected.item.assetId,
              fileName: activeSelected.item.fileName,
              contentType: activeSelected.item.contentType,
              size: activeSelected.item.size,
              sha256: activeSelected.item.sha256,
            }}
            title={activeSelected.item.fileName}
          />
        ) : activeSelected?.kind === 'material' ? (
          <InlineMaterialPreview taskId={taskId} material={activeSelected.item} readMaterial={readMaterial} />
        ) : null}
      </div>
    </div>
  );
}
