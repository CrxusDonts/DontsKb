import { suggestHtmlTitle } from '@dontskb/editor/browser/html-input';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Dialog, DialogContent } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Code, FileCode, Upload, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { PagePicker } from '../../ui/page-picker';
import { authSession } from '../auth/auth-client';
import { getDraftAccount } from '../auth/draft-account';
import { rememberHtmlDialogTrigger, restoreFocus, takeTrigger } from './html-dialog-focus';
import { HtmlPreview } from './html-preview';
import { type HtmlDraftSessionOptions, useHtmlDraftSession } from './use-html-draft-session';

export { rememberHtmlDialogTrigger } from './html-dialog-focus';

const inputClassName =
  'w-full rounded-full border-[0.5px] border-kb-hairline bg-kb-glass px-3.5 py-2 text-kb-ink transition-colors hover:border-kb-line-strong focus-visible:border-kb-amber focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring';
const textareaClassName =
  'w-full rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-glass px-4 py-3 text-kb-ink transition-colors hover:border-kb-line-strong focus-visible:border-kb-amber focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring';

export interface HtmlDialogProps extends HtmlDraftSessionOptions {
  excludedOrigins?: readonly string[];
  destinations?: readonly { id: string; title: string }[];
}

export function HtmlDialog(props: HtmlDialogProps) {
  // A new target is a new lifecycle. Old uploads and reads cannot mutate this session.
  return props.store ? (
    <HtmlDialogSession key={props.draftKey} {...props} />
  ) : (
    <HtmlAccountDialog key={props.draftKey} {...props} />
  );
}

function HtmlAccountDialog(props: HtmlDialogProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const stopped = useRef(false);
  const [closed, setClosed] = useState(false);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const [accountKey, setAccountKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    stopped.current = true;
    setClosed(true);
    onClose.current();
    restoreFocus(trigger.current);
  };
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    trigger.current ??= takeTrigger();
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      active = false;
      controller.abort();
      close();
    });
    void getDraftAccount(controller.signal)
      .then(userId => {
        if (!active || stopped.current) return;
        if (trigger.current) rememberHtmlDialogTrigger(trigger.current);
        setAccountKey(`html-account:${encodeURIComponent(userId)}:${props.draftKey}`);
      })
      .catch(caught => {
        if (active && !stopped.current)
          setError(caught instanceof Error && caught.message ? caught.message : '无法确认草稿所属账号，请稍后重试。');
      });
    return () => {
      active = false;
      controller.abort();
      unsubscribe();
      restoreFocus(trigger.current);
    };
  }, [props.draftKey]);
  if (closed) return null;
  if (accountKey) return <HtmlDialogSession key={accountKey} {...props} draftKey={accountKey} />;
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        ref={dialog}
        className="html-dialog m-0 w-[calc(100%-2rem)] max-w-[1100px]! max-h-[calc(100dvh-2rem)] rounded-kb-hero-panel kb-reading-sheet text-kb-ink max-md:w-screen max-md:h-dvh max-md:max-h-dvh max-md:rounded-none"
        aria-label="HTML 草稿"
        aria-describedby={undefined}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
      >
        <div className="p-5">
          <p role={error ? 'alert' : 'status'}>
            {!error && <Spinner className="me-1.5 align-middle" />}
            {error ?? '正在确认草稿所属账号…'}
          </p>
          <Button variant="secondary" onClick={close}>
            取消
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HtmlDialogSession(props: HtmlDialogProps) {
  const { mode = 'insert', excludedOrigins, destinations = [] } = props;
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const {
    draft,
    loadState,
    hasDraftConflict,
    closed,
    baseDisabled,
    disabled,
    valid,
    reading,
    closing,
    busy,
    error,
    inputError,
    sourceValid,
    preview,
    previewActive,
    codeOpen,
    closeCode,
    sourceInput,
    titleInput,
    dropTarget,
    requestClose,
    chooseFile,
    changeSource,
    handleSourcePaste,
    showPreview,
    openCode,
    submit,
    update,
    resolveInitialChoice,
  } = useHtmlDraftSession(props);
  if (closed) return null;
  const stale =
    preview &&
    (preview.sourceRevision !== draft.sourceRevision || preview.externalResources !== draft.externalResources);
  const fence = /^\s*(`{3,}|~{3,})(?:html)?[^\S\n]*\n([\s\S]*?)\n\1\s*$/i.exec(draft.source);
  const heading = mode === 'edit' ? '编辑 HTML' : mode === 'save' ? '导入 HTML' : '插入 HTML';
  const submitLabel = mode === 'save' ? '保存并打开' : mode === 'edit' ? '保存修改' : '插入文章';
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) void requestClose();
      }}
    >
      <DialogContent
        ref={dialog}
        size="xl"
        className="html-dialog m-0 w-[calc(100%-2rem)] max-w-[1100px]! max-h-[calc(100dvh-2rem)] rounded-kb-hero-panel kb-reading-sheet text-kb-ink max-md:w-screen max-md:h-dvh max-md:max-h-dvh max-md:rounded-none flex flex-col gap-0 overflow-hidden p-0 [&>[data-slot=dialog-close]]:hidden"
        aria-labelledby={`${id}-title`}
        aria-describedby={undefined}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onInteractOutside={event => event.preventDefault()}
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
        onDrop={event => {
          event.preventDefault();
          if (!disabled) void chooseFile(event.dataTransfer.files[0]);
        }}
        onKeyDown={event => event.stopPropagation()}
      >
        <header className="html-dialog-header flex shrink-0 items-center justify-between gap-3 border-b-[0.5px] border-kb-hairline bg-transparent px-5 py-3.5 max-md:pt-[max(16px,env(safe-area-inset-top))]">
          <h2 id={`${id}-title`} className="m-0 text-lg font-semibold text-kb-ink">
            {heading}
          </h2>
          <Button
            size="sm"
            variant="glass"
            className="size-9 rounded-full p-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            aria-label="关闭 HTML 窗口"
            disabled={closing}
            onClick={() => void requestClose()}
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </header>
        {hasDraftConflict ? (
          <div className="shrink-0 border-b-[0.5px] border-kb-hairline px-5 py-3" role="status">
            <p className="m-0 mb-2 text-sm">发现未完成草稿</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={busy !== null || closing}
                onClick={() => void resolveInitialChoice(false)}
              >
                继续草稿
              </Button>
              <Button
                variant="secondary"
                disabled={busy !== null || closing}
                onClick={() => void resolveInitialChoice(true)}
              >
                使用拖入文件（替换当前草稿）
              </Button>
            </div>
          </div>
        ) : null}
        {loadState === 'loading' ? (
          <p className="p-5 text-sm text-kb-fg-muted" role="status">
            <Spinner className="me-1.5 align-middle" />
            正在读取 HTML 草稿…
          </p>
        ) : (
          <div className="html-import-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 max-md:px-4">
            <input
              ref={fileInput}
              type="file"
              accept=".html,.htm,text/html"
              aria-label="选择 HTML 文件"
              className="sr-only"
              tabIndex={-1}
              disabled={disabled}
              onChange={event => {
                void chooseFile(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
            {!preview && !codeOpen ? (
              <div
                ref={dropTarget}
                tabIndex={0}
                className={`grid min-h-72 place-items-center rounded-kb-tile border border-dashed p-8 text-center focus-visible:outline-2 focus-visible:outline-kb-amber ${dragging ? 'border-kb-amber bg-kb-accent-soft' : 'border-kb-hairline bg-kb-well/50'}`}
                onDragOver={event => {
                  if (!disabled && event.dataTransfer.types.includes('Files')) {
                    event.preventDefault();
                    setDragging(true);
                  }
                }}
                onDragLeave={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  setDragging(false);
                  if (!disabled) void chooseFile(event.dataTransfer.files[0]);
                }}
              >
                <div className="grid justify-items-center gap-3">
                  <FileCode size={36} className="text-kb-amber" aria-hidden="true" />
                  <p className="m-0 text-base font-medium">把 HTML 文件拖到这里</p>
                  <p className="m-0 text-sm text-kb-fg-muted">保存 AI 生成的网页、图表或交互内容</p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={disabled}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Upload size={17} aria-hidden="true" />
                      选择文件
                    </Button>
                    <Button className="min-h-11" disabled={disabled} onClick={openCode}>
                      粘贴代码
                    </Button>
                  </div>
                  <span className="text-xs text-kb-fg-faint">支持 .html / .htm，最大 5 MB</span>
                </div>
              </div>
            ) : null}
            <Tabs
              value={codeOpen ? 'source' : 'preview'}
              onValueChange={value => (value === 'source' ? openCode() : closeCode())}
              className="mb-4 min-w-0"
            >
              {(codeOpen || preview) && (
                <TabsList aria-label="HTML 编辑视图">
                  <TabsTrigger value="source">源码</TabsTrigger>
                  <TabsTrigger value="preview" disabled={!preview}>
                    预览
                  </TabsTrigger>
                </TabsList>
              )}
              <div className={codeOpen || preview ? 'grid min-w-0 gap-5 md:grid-cols-2' : ''}>
                <TabsContent
                  value="source"
                  forceMount
                  asChild
                  className={codeOpen || preview ? 'data-[state=inactive]:block' : undefined}
                >
                  <section hidden={!codeOpen && !preview} aria-label="HTML 输入" className="min-w-0">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor={`${id}-source`} className="text-sm font-medium">
                        HTML 代码
                      </label>
                      <Button variant="ghost" disabled={disabled} onClick={() => fileInput.current?.click()}>
                        选择文件
                      </Button>
                    </div>
                    <Textarea
                      ref={sourceInput}
                      id={`${id}-source`}
                      className={`${textareaClassName} min-h-56 resize-y font-mono text-xs max-md:text-base`}
                      value={draft.source}
                      disabled={disabled}
                      aria-invalid={!!inputError}
                      aria-describedby={inputError ? `${id}-input-error` : undefined}
                      spellCheck={false}
                      placeholder="粘贴完整 HTML 或一段 HTML 代码"
                      onChange={event => changeSource(event.currentTarget.value)}
                      onPaste={handleSourcePaste}
                    />
                    {fence ? (
                      <Button disabled={disabled} className="mt-2" onClick={() => changeSource(fence[2]!)}>
                        移除代码围栏
                      </Button>
                    ) : null}
                    <div className="mt-3 flex justify-end gap-2">
                      {preview ? (
                        <Button disabled={disabled} onClick={() => closeCode()}>
                          返回预览
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        disabled={disabled || !!inputError || !sourceValid}
                        onClick={() => showPreview()}
                      >
                        {preview ? '更新预览' : '查看效果'}
                      </Button>
                    </div>
                  </section>
                </TabsContent>
                {inputError ? (
                  <p id={`${id}-input-error`} role="alert" className="text-sm text-kb-danger">
                    {inputError}
                  </p>
                ) : null}
                {preview ? (
                  <TabsContent value="preview" forceMount asChild className="data-[state=inactive]:block">
                    <section aria-label="HTML 预览" className="min-w-0">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-all text-xs text-kb-fg-muted">
                          {draft.filename === 'content.html' ? '来自粘贴代码' : draft.filename}
                        </span>
                        <div className="flex gap-1">
                          <Button variant="ghost" disabled={disabled} onClick={openCode}>
                            <Code size={16} aria-hidden="true" />
                            编辑源码
                          </Button>
                          <Button variant="ghost" disabled={disabled} onClick={() => fileInput.current?.click()}>
                            更换文件
                          </Button>
                        </div>
                      </div>
                      {stale ? (
                        <p
                          role="status"
                          className="mb-2 flex items-center justify-between gap-2 text-xs text-kb-fg-muted"
                        >
                          内容有更新，当前显示上一次预览
                          <Button disabled={disabled || !!inputError} onClick={() => showPreview()}>
                            更新预览
                          </Button>
                        </p>
                      ) : null}
                      <HtmlPreview
                        key={preview.instance}
                        source={preview.source}
                        externalResources={preview.externalResources}
                        title={draft.title || 'HTML 预览'}
                        height={mode === 'save' ? 'clamp(280px, 52dvh, 640px)' : draft.height}
                        active={previewActive}
                        {...(excludedOrigins === undefined ? {} : { excludedOrigins })}
                      />
                    </section>
                  </TabsContent>
                ) : null}
                {!preview && codeOpen && (
                  <div className="hidden min-h-56 items-center justify-center rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 p-6 text-center text-kb-ink-2 md:flex">
                    点击“查看效果”生成预览
                  </div>
                )}
              </div>
            </Tabs>
            {draft.source.trim() ? (
              <div className="mt-4 grid gap-4">
                <label className="grid gap-1.5 text-sm" htmlFor={`${id}-name`}>
                  标题
                  <Input
                    ref={titleInput}
                    id={`${id}-name`}
                    value={draft.title}
                    maxLength={200}
                    placeholder={suggestHtmlTitle(draft.source, draft.filename)}
                    disabled={disabled}
                    onChange={event => {
                      update({ title: event.currentTarget.value, titleEdited: true });
                    }}
                  />
                </label>
                {mode === 'save' ? (
                  <label
                    className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-kb-fg-muted"
                    htmlFor={`${id}-parent`}
                  >
                    保存到
                    <PagePicker
                      id={`${id}-parent`}
                      className={`${inputClassName} w-auto flex-1`}
                      aria-label="保存到"
                      value={draft.parentId ?? ''}
                      disabled={disabled}
                      onValueChange={value => update({ parentId: value || null })}
                    >
                      <option value="">个人工作区</option>
                      {draft.parentId && !destinations.some(item => item.id === draft.parentId) ? (
                        <option value={draft.parentId}>原保存位置</option>
                      ) : null}
                      {destinations.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </PagePicker>
                  </label>
                ) : (
                  <p className="m-0 text-xs text-kb-fg-muted">
                    {mode === 'insert' ? '将插入正文当前的位置' : '修改当前 HTML 内容'}
                  </p>
                )}
                <details className="html-import-settings rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 px-4 py-2.5">
                  <summary className="min-h-9 cursor-pointer content-center text-sm text-kb-ink-2 focus-visible:outline-2 focus-visible:outline-kb-amber">
                    更多设置
                  </summary>
                  <div className="grid gap-4 pt-3 pb-2">
                    <label className="grid gap-2 text-sm" htmlFor={`${id}-caption`}>
                      说明
                      <Textarea
                        id={`${id}-caption`}
                        className={`${textareaClassName} min-h-20 resize-y`}
                        value={draft.caption}
                        maxLength={2000}
                        disabled={disabled}
                        onChange={event => update({ caption: event.currentTarget.value })}
                      />
                    </label>
                    <label className="flex min-h-11 items-start gap-3 text-sm">
                      <Checkbox
                        aria-label="加载外部资源"
                        checked={draft.externalResources}
                        disabled={disabled}
                        onCheckedChange={checked => update({ externalResources: checked === true })}
                      />
                      <span>
                        加载外部资源
                        <span className="mt-1 block text-xs leading-5 text-kb-fg-muted">
                          保留远程图片、字体和脚本效果；关闭后仅使用文件内资源。
                        </span>
                      </span>
                    </label>
                    {mode !== 'save' || draft.height < 280 || draft.height > 960 || !Number.isInteger(draft.height) ? (
                      <label className="grid gap-2 text-sm" htmlFor={`${id}-height`}>
                        显示高度（像素）
                        <Input
                          id={`${id}-height`}
                          type="number"
                          min={280}
                          max={960}
                          step={1}
                          value={Number.isNaN(draft.height) ? '' : draft.height}
                          disabled={disabled}
                          onChange={event => update({ height: event.currentTarget.valueAsNumber })}
                        />
                      </label>
                    ) : null}
                    {draft.height < 280 || draft.height > 960 || !Number.isInteger(draft.height) ? (
                      <p role="alert" className="text-sm text-kb-danger">
                        显示高度需为 280–960 的整数。
                      </p>
                    ) : null}
                  </div>
                </details>
              </div>
            ) : null}
          </div>
        )}
        {draft.creationPending && !busy ? (
          <p role="status" className="m-0 border-t-[0.5px] border-kb-hairline px-5 py-3 text-sm text-kb-ink-2">
            此前保存结果尚未确认，请先重试确认；输入内容会保持不变。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 shrink-0 border-t-[0.5px] border-kb-hairline px-5 py-3 text-sm text-kb-danger">
            {error}
          </p>
        ) : null}
        <footer className="html-dialog-actions flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-[0.5px] border-kb-hairline px-5 py-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))]">
          <span role="status" className="text-xs text-kb-fg-muted">
            {(reading || closing || busy) && <Spinner className="me-1.5 align-middle" />}
            {reading
              ? '正在读取文件…'
              : closing
                ? '正在保留草稿…'
                : busy === 'persisting'
                  ? '正在暂存 HTML 草稿…'
                  : busy === 'uploading'
                    ? '正在上传 HTML 文件…'
                    : busy === 'saving'
                      ? '正在保存 HTML…'
                      : '关闭后可恢复草稿'}
          </span>
          <div className="flex gap-2">
            <Button className="min-h-11" disabled={closing} onClick={() => void requestClose()}>
              取消
            </Button>
            <Button
              className="min-h-11"
              variant="primary"
              disabled={!valid || baseDisabled}
              aria-label={
                busy ? { persisting: '正在暂存…', uploading: '正在上传…', saving: '正在保存…' }[busy] : undefined
              }
              aria-busy={busy !== null}
              onClick={() => void submit()}
            >
              {submitLabel}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
