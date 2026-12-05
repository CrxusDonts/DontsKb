import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, type RefObject, useRef } from 'react';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { BlogPostRecord, BlogTagPage } from './blog-api';

export type BlogTagAction = { slug: string; kind: 'rename' | 'merge' | 'remove' | 'inspect' };

export const blogTagActionTitles: Record<BlogTagAction['kind'], string> = {
  rename: '重命名标签',
  merge: '合并标签',
  remove: '移除标签',
  inspect: '关联文章',
};

export interface SelectedBlogTag {
  tag: { name: string; slug: string };
  names: string[];
  count: number;
  posts: BlogPostRecord[];
}

export function BlogTagActionDialog({
  action,
  selected,
  associationTotal,
  associationNextCursor,
  busy,
  blocked,
  needsRefresh,
  readingBatch,
  batchError,
  notice,
  feedback,
  name,
  onNameChange,
  nameInput,
  actionTrigger,
  target,
  onTargetChange,
  targetQuery,
  onTargetQueryChange,
  targetTags,
  targetError,
  onRetryTargetLookup,
  canSubmit,
  onClose,
  onRetryBatch,
  onRefresh,
  onNextBatch,
  onSubmit,
}: {
  action: BlogTagAction | null;
  selected: SelectedBlogTag | undefined;
  associationTotal: number;
  associationNextCursor: string | null;
  busy: boolean;
  blocked: boolean;
  needsRefresh: boolean;
  readingBatch: boolean;
  batchError: string;
  notice: { text: string; tone: 'error' | 'success' } | null;
  feedback: ReactNode;
  name: string;
  onNameChange: (value: string) => void;
  nameInput: RefObject<HTMLInputElement | null>;
  actionTrigger: RefObject<HTMLElement | null>;
  target: string;
  onTargetChange: (value: string) => void;
  targetQuery: string;
  onTargetQueryChange: (value: string) => void;
  targetTags: BlogTagPage['items'] | null;
  targetError: string;
  onRetryTargetLookup: () => void;
  canSubmit: boolean;
  onClose: () => void;
  onRetryBatch: () => void;
  onRefresh: () => void;
  onNextBatch: () => void;
  onSubmit: () => void;
}) {
  const composing = useRef(false);
  const guardComposition = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && ['Escape', 'Enter'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <Dialog
      open={Boolean(action)}
      onOpenChange={value => {
        if (!value && !busy) onClose();
      }}
    >
      <DialogContent
        aria-labelledby="tag-action-title"
        aria-describedby="tag-action-description"
        showCloseButton={false}
        className="gap-0 p-0"
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onKeyDownCapture={guardComposition}
        onEscapeKeyDown={event => {
          if (busy || composing.current || isImeComposing(event)) event.preventDefault();
        }}
        onInteractOutside={event => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          actionTrigger.current?.focus();
        }}
        onOpenAutoFocus={event => {
          if (action?.kind === 'rename') {
            event.preventDefault();
            nameInput.current?.focus();
          }
        }}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b-[0.5px] border-kb-hairline px-5 py-4">
          <DialogTitle id="tag-action-title" className="m-0 text-lg font-semibold">
            {action && blogTagActionTitles[action.kind]}
            {selected && ` · ${selected.tag.name}`}
          </DialogTitle>
          <Tooltip content="关闭">
            <IconButton
              variant="ghost"
              size="sm"
              label="关闭标签管理"
              icon={<X size={16} aria-hidden="true" />}
              disabled={busy}
              onClick={onClose}
            />
          </Tooltip>
        </header>
        <DialogDescription id="tag-action-description" className="px-5 pt-3">
          修改先保存到文章发布草稿，重新发布后才会公开。
        </DialogDescription>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
          {feedback}
          {selected ? (
            <div className="grid gap-4">
              {action?.kind === 'rename' && (
                <Field label="标签名称" description="保持原标签网址，只修改显示名称。">
                  {props => (
                    <Input
                      {...props}
                      ref={nameInput}
                      maxLength={50}
                      value={name}
                      disabled={busy}
                      onChange={event => onNameChange(event.target.value)}
                    />
                  )}
                </Field>
              )}
              {action?.kind === 'merge' && (
                <div className="grid gap-3">
                  <Input
                    aria-label="搜索目标标签"
                    value={targetQuery}
                    onChange={event => {
                      onTargetQueryChange(event.target.value);
                      onTargetChange('');
                    }}
                    placeholder="名称或标签网址"
                  />
                  {targetError && (
                    <InlineNotice
                      tone="error"
                      action={
                        <Button size="sm" variant="ghost" onClick={onRetryTargetLookup}>
                          重试查找目标标签
                        </Button>
                      }
                    >
                      {targetError}
                    </InlineNotice>
                  )}
                  <Field label="合并到" description="文章中已有目标标签会自动去重。">
                    {props => (
                      <Select value={target} disabled={busy || !targetTags} onValueChange={onTargetChange}>
                        <SelectTrigger
                          {...props}
                          aria-label="合并到"
                          className="w-full"
                          onKeyDownCapture={guardComposition}
                        >
                          <SelectValue placeholder={targetTags || targetError ? '选择已有标签' : '正在查找目标标签…'} />
                        </SelectTrigger>
                        <SelectContent
                          onKeyDownCapture={guardComposition}
                          onEscapeKeyDown={event => {
                            if (composing.current || isImeComposing(event)) event.preventDefault();
                          }}
                        >
                          {targetTags
                            ?.filter(value => value.slug !== action.slug)
                            .map(value => (
                              <SelectItem key={value.slug} value={value.slug}>
                                {value.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    )}
                  </Field>
                </div>
              )}
              {action?.kind !== 'inspect' && !readingBatch && !batchError && (
                <p className="m-0 text-sm leading-7 text-kb-fg-muted">
                  将修改本批 {selected.posts.length} 篇文章的发布草稿（共 {associationTotal}{' '}
                  篇关联）。已公开的版本保持原样，重新发布文章后才会生效。
                </p>
              )}
              <div>
                <h3 className="m-0 mb-2 text-sm font-medium">
                  {action?.kind === 'inspect' ? '使用这个标签的文章' : '本次涉及的文章'}
                </h3>
                {readingBatch ? (
                  <LoadingPlaceholder list compact label="正在读取关联文章…" />
                ) : batchError ? (
                  <InlineNotice tone="error">{batchError}</InlineNotice>
                ) : !selected.posts.length ? (
                  <p className="text-sm text-kb-fg-muted">暂无关联文章。</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-kb-hairline p-0">
                    {selected.posts.map(post => (
                      <li key={post.id} className="py-2 text-sm">
                        {post.sourceDocumentId ? (
                          <a
                            href={`/documents/${post.sourceDocumentId}`}
                            className="break-words text-kb-amber hover:underline"
                          >
                            {post.metadata.title}
                          </a>
                        ) : (
                          <span className="break-words">
                            {post.metadata.title} <span className="text-xs text-kb-fg-muted">· 来源已删除</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm leading-7 text-kb-fg-muted">这个标签已变化，请重新读取后再操作。</p>
          )}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline px-5 py-4">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </Button>
          {batchError && !needsRefresh && (
            <Button size="sm" disabled={busy || blocked} onClick={onRetryBatch}>
              重试读取关联文章
            </Button>
          )}
          {notice?.tone === 'error' && (
            <Button size="sm" disabled={busy || blocked || readingBatch} onClick={onRefresh}>
              重新读取标签
            </Button>
          )}
          {action?.kind === 'inspect' && associationNextCursor && !batchError && (
            <Button disabled={busy || blocked || readingBatch} onClick={onNextBatch}>
              下一批关联文章
            </Button>
          )}
          {action?.kind !== 'inspect' && (
            <Button variant="primary" aria-busy={busy} disabled={busy || blocked || !canSubmit} onClick={onSubmit}>
              确认修改草稿
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
