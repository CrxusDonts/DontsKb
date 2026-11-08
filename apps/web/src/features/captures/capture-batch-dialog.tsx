import { Button } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { confirmAction } from '../../ui/confirm-action';
import { InlineNotice } from '../../ui/inline-notice';
import { PagePicker } from '../../ui/page-picker';
import type { Capture } from './capture-api';
import { CaptureDocumentContent } from './capture-document-dialog';
import type { CaptureBatch } from './use-capture-batch';

export function CaptureBatchDialog({
  batch: state,
  selected,
  onSelectionChange,
  pages,
  pagesLoading,
  pagesError,
  onReloadPages,
  onClose,
}: {
  batch: CaptureBatch;
  selected: Capture[];
  onSelectionChange: (ids: string[]) => void;
  pages: { id: string; title: string }[];
  pagesLoading: boolean;
  pagesError?: boolean;
  onReloadPages?: () => void;
  onClose: () => void;
}) {
  const {
    mode,
    title,
    setTitle,
    parentId,
    setParentId,
    documentId,
    setDocumentId,
    preview,
    result,
    frozen,
    busy,
    confirmUnknown,
    needsRefresh,
    error,
    setError,
    command,
    batch,
    prepare,
    confirm,
    refresh,
  } = state;
  const initial = useRef({ title, parentId, documentId });
  const closeGuard = useRef(async () => true);
  closeGuard.current = async () => {
    if (frozen) {
      setError('正在处理，请稍候');
      return false;
    }
    return (
      !!result ||
      !(
        preview ||
        title !== initial.current.title ||
        parentId !== initial.current.parentId ||
        documentId !== initial.current.documentId
      ) ||
      confirmAction('离开将放弃本次整理设置，原卡片仍会保留。', {
        title: '整理设置尚未保存',
        confirmLabel: '放弃并离开',
        cancelLabel: '继续整理',
      })
    );
  };
  useEffect(() => state.registerReviewDeparture(() => closeGuard.current()), [state.registerReviewDeparture]);
  const close = async () => {
    if (await closeGuard.current()) onClose();
  };
  const picker = (label: string, value: string, onValueChange: (value: string) => void, root = false) => (
    <label className="grid gap-2 text-[13px]">
      {label}
      <PagePicker aria-label={label} value={value} disabled={frozen || pagesLoading} onValueChange={onValueChange}>
        <option value="">{root ? '工作区根目录' : '选择页面'}</option>
        {pages.map(page => (
          <option key={page.id} value={page.id}>
            {page.title}
          </option>
        ))}
      </PagePicker>
    </label>
  );
  const move = (index: number, offset: number) => {
    const ids = selected.map(item => item.id);
    [ids[index], ids[index + offset]] = [ids[index + offset]!, ids[index]!];
    onSelectionChange(ids);
  };
  return (
    <Dialog
      open={mode !== 'overview' || !!result || !!error}
      onOpenChange={open => {
        if (!open) void close();
      }}
    >
      <DialogContent
        size="lg"
        className="capture-batch-dialog max-w-[720px] max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:rounded-none max-md:content-start"
        onEscapeKeyDown={event => {
          event.preventDefault();
          if (!event.isComposing && event.keyCode !== 229) void close();
        }}
        onPointerDownOutside={event => {
          event.preventDefault();
          const target = event.detail.originalEvent.target;
          if (
            !(target instanceof Element && target.closest('.brand-confirm')) &&
            !document.querySelector('.brand-confirm[open]')
          )
            void close();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {result
              ? '整理完成'
              : preview
                ? '确认整理页'
                : mode === 'link'
                  ? '关联页面'
                  : mode === 'append'
                    ? '追加到文章'
                    : '整理材料'}
          </DialogTitle>
          <DialogDescription>保留原始材料，预览并确认后再写入页面。</DialogDescription>
        </DialogHeader>
        {error && (
          <InlineNotice
            tone="error"
            action={
              needsRefresh ? (
                <Button disabled={busy} onClick={() => void refresh().then(onClose)}>
                  刷新并重新选择
                </Button>
              ) : command ? (
                <Button disabled={busy} onClick={() => void batch(command.action)}>
                  重试同一操作
                </Button>
              ) : undefined
            }
          >
            {error}
          </InlineNotice>
        )}
        {result ? (
          <div role="status" className="grid gap-4">
            <p>{result.items.length} 张卡片已整理，原始材料仍保留。</p>
            <a className="text-kb-tint-fg" href={result.webPath}>
              打开页面
            </a>
            <Button onClick={onClose}>继续整理</Button>
          </div>
        ) : preview ? (
          <>
            <p className="m-0 font-semibold">{preview.title}</p>
            <CaptureDocumentContent
              {...(preview.content ? { content: preview.content } : { markdown: preview.markdown ?? '' })}
            />
            <DialogFooter>
              <Button disabled={frozen} onClick={() => state.setPreview(null)}>
                返回调整
              </Button>
              <Button variant="primary" disabled={busy || needsRefresh} aria-busy={busy} onClick={() => void confirm()}>
                {confirmUnknown ? '重试同一预览' : preview.mode === 'append' ? '确认追加到页面' : '确认生成页面'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            {mode === 'merge' && (
              <>
                <ol aria-label="整理材料顺序" className="m-0 grid max-h-[32dvh] list-none gap-2 overflow-y-auto p-0">
                  {selected.map((item, index) => (
                    <li
                      key={item.id}
                      className="flex items-center gap-2 rounded-[14px] border border-kb-line bg-kb-subtle px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {index + 1}. {item.displayTitle}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`上移 ${item.displayTitle}`}
                        disabled={frozen || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`下移 ${item.displayTitle}`}
                        disabled={frozen || index === selected.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`移出 ${item.displayTitle}`}
                        disabled={frozen}
                        onClick={() => {
                          const ids = selected.filter(capture => capture.id !== item.id).map(capture => capture.id);
                          onSelectionChange(ids);
                          if (!ids.length) onClose();
                        }}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ol>
                <label className="grid gap-2">
                  新页面标题
                  <Input
                    aria-label="整理页面标题"
                    value={title}
                    maxLength={200}
                    disabled={frozen}
                    onChange={event => setTitle(event.target.value)}
                    onKeyDown={event => {
                      if (
                        event.key === 'Enter' &&
                        (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                      }
                    }}
                  />
                </label>
                {picker('整理页面位置', parentId, setParentId, true)}
              </>
            )}
            {mode === 'append' && picker('追加目标页面', documentId, setDocumentId)}
            {mode === 'link' && picker('关联目标页面', documentId, setDocumentId)}
            {pagesError && (
              <InlineNotice
                tone="error"
                action={
                  <Button disabled={frozen} onClick={onReloadPages}>
                    重试
                  </Button>
                }
              >
                无法加载页面位置
              </InlineNotice>
            )}
            <DialogFooter>
              <Button
                variant="primary"
                disabled={
                  frozen || needsRefresh || !selected.length || (mode === 'merge' ? !title.trim() : !documentId)
                }
                onClick={() => void (mode === 'link' ? batch('link') : prepare())}
              >
                {mode === 'link' ? '关联' : '生成预览'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
