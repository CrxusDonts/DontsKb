import { Button } from '@dontskb/ui/button';
import { Dialog } from '@dontskb/ui/dialog';
import { Input } from '@dontskb/ui/input';
import { Select } from '@dontskb/ui/select';
import { Textarea } from '@dontskb/ui/textarea';
import { PaperclipIcon, PaperPlaneRightIcon, StopCircleIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

export interface SendOptions {
  kind?: 'answer' | 'research' | 'edit' | 'collect' | 'action' | undefined;
  captures?: { id: string; title: string }[] | undefined;
  contexts?: { id: string; title: string }[] | undefined;
  steer?: { id: string; goalRevision: number } | undefined;
}
interface Draft {
  text: string;
  operationId?: string;
  options?: SendOptions | undefined;
}
function readDraft(key: string): Draft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      typeof value === 'object' &&
      value !== null &&
      'text' in value &&
      typeof value.text === 'string' &&
      value.text.length <= 18000 &&
      (!('operationId' in value) || typeof value.operationId === 'string')
    )
      return value as Draft;
  } catch {
    /* Keep unrecognized local records; never overwrite them on mount. */
  }
  return { text: '' };
}
export function AgentComposer({
  scope,
  running,
  available,
  busy,
  onSend,
  activeTask,
  onSearch,
  currentDocument,
  currentCapture,
  modelName,
  onStop,
  starter,
  onStarterConsumed,
}: {
  onStarterConsumed?: (() => void) | undefined;
  starter?: { id: string; kind: NonNullable<SendOptions['kind']>; text: string } | undefined;
  modelName?: string | undefined;
  onStop?: (() => void) | undefined;
  currentCapture?: { id: string; title: string; revision: number } | undefined;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  scope: string;
  running: boolean;
  available: boolean;
  busy: boolean;
  onSend: (operationId: string, goal: string, options?: SendOptions) => Promise<boolean | 'rejected'>;
  activeTask?: { id: string; goalRevision: number } | undefined;
  onSearch?: (query: string) => Promise<{ id: string; title: string; snippet: string }[]>;
}) {
  const key = `dontskb:personal-agent-draft:v1:${scope}`;
  const [draft, setDraft] = useState<Draft>(() => readDraft(key));
  const consumedStarter = useRef<string | undefined>(undefined);
  const input = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!starter || consumedStarter.current === starter.id) return;
    consumedStarter.current = starter.id;
    onStarterConsumed?.();
    if (draft.text || draft.operationId) return;
    persist({ text: starter.text, options: { kind: starter.kind } });
    input.current?.focus({ preventScroll: true });
  }, [starter?.id]);
  const [storageError, setStorageError] = useState(false);
  const [sending, setSending] = useState(false);
  const composing = useRef(false);
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<{ id: string; title: string; snippet: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const frozenInput = !!draft.operationId || sending;
  function options(next: SendOptions) {
    persist({ ...draft, options: next });
  }
  async function search() {
    if (!onSearch || !query.trim()) return;
    setSearching(true);
    setSearchError(false);
    try {
      setMatches(await onSearch(query));
    } catch {
      setSearchError(true);
    } finally {
      setSearching(false);
    }
  }
  function persist(next: Draft) {
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }
  async function send() {
    if (sending || busy || !available || !draft.text.trim()) return;
    const frozen = { text: draft.text, options: draft.options, operationId: draft.operationId ?? crypto.randomUUID() };
    if (!persist(frozen)) return;
    setSending(true);
    try {
      const outcome = frozen.options
        ? await onSend(frozen.operationId, frozen.text, frozen.options)
        : await onSend(frozen.operationId, frozen.text);
      if (outcome === 'rejected') persist({ text: frozen.text, options: frozen.options });
      if (outcome === true) {
        const current = readDraft(key);
        if (current.operationId === frozen.operationId && current.text === frozen.text)
          persist({ text: '', options: { kind: frozen.options?.kind, contexts: [], captures: [] } });
      }
    } finally {
      setSending(false);
    }
  }
  return (
    <form
      className="personal-agent-composer"
      onSubmit={event => {
        event.preventDefault();
        void send();
      }}
    >
      <div className="personal-composer-box">
        {draft.options?.contexts?.length || draft.options?.captures?.length ? (
          <div className="personal-composer-contexts" aria-label="已附加上下文">
            {draft.options.contexts?.map(item => (
              <Button
                key={item.id}
                variant="ghost"
                size="sm"
                disabled={frozenInput}
                aria-label={`移除上下文 ${item.title}`}
                onClick={() =>
                  options({ ...draft.options, contexts: draft.options?.contexts?.filter(v => v.id !== item.id) })
                }
              >
                <PaperclipIcon aria-hidden />
                <span className="truncate">{item.title}</span>
                <XIcon aria-hidden />
              </Button>
            ))}
            {draft.options.captures?.map(item => (
              <Button
                key={item.id}
                variant="ghost"
                size="sm"
                disabled={frozenInput}
                aria-label={`移除卡片 ${item.title}`}
                onClick={() =>
                  options({ ...draft.options, captures: draft.options?.captures?.filter(v => v.id !== item.id) })
                }
              >
                <PaperclipIcon aria-hidden />
                <span className="truncate">{item.title}</span>
                <XIcon aria-hidden />
              </Button>
            ))}
          </div>
        ) : null}
        <Textarea
          ref={input}
          variant="plain"
          aria-label="给 Agent 发送消息"
          maxLength={18000}
          value={draft.text}
          readOnly={!!draft.operationId || sending}
          className="personal-composer-input"
          rows={2}
          placeholder={
            draft.options?.steer
              ? '补充当前任务的要求…'
              : running
                ? '当前任务结束后，再处理这个问题…'
                : '给 Agent 发送消息…'
          }
          onChange={event => persist({ ...draft, text: event.target.value })}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={event => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              event.nativeEvent.keyCode !== 229 &&
              !composing.current
            ) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="personal-composer-toolbar">
          <Select
            aria-label="任务类型"
            value={draft.options?.kind ?? 'answer'}
            variant="ghost"
            size="sm"
            className="personal-mode-select"
            disabled={frozenInput}
            onValueChange={value =>
              options({
                ...draft.options,
                kind: value as SendOptions['kind'],
                ...(value === 'answer' || value === 'action' ? { contexts: [], captures: [] } : {}),
                ...(value === 'collect' ? { contexts: [] } : {}),
              })
            }
          >
            <option value="answer">文字问答</option>
            <option value="research">知识研究</option>
            <option value="edit">文章修改</option>
            <option value="collect">收集整理</option>
            <option value="action">服务操作</option>
          </Select>
          {onSearch &&
          (draft.options?.kind === 'research' || draft.options?.kind === 'edit') &&
          !draft.options.steer ? (
            <Button
              variant="ghost"
              size="sm"
              className="personal-context-tool"
              aria-label="选择文章"
              disabled={frozenInput}
              onClick={() => setPicker(true)}
            >
              <PaperclipIcon aria-hidden />
              <span>上下文</span>
            </Button>
          ) : null}
          {modelName ? (
            <span className="personal-composer-model" title={modelName}>
              {modelName}
            </span>
          ) : null}
          <div className="personal-composer-send">
            {onStop ? (
              <Button size="sm" variant="ghost" className="personal-stop" onClick={onStop} disabled={busy}>
                <StopCircleIcon aria-hidden />
                <span>停止</span>
              </Button>
            ) : null}
            {activeTask ? (
              <Select
                aria-label="发送方式"
                value={draft.options?.steer ? 'steer' : 'queue'}
                variant="ghost"
                size="sm"
                className="personal-send-mode"
                disabled={frozenInput}
                renderValue={() => null}
                onValueChange={value =>
                  options({ ...draft.options, steer: value === 'steer' ? activeTask : undefined })
                }
              >
                <option value="queue">排队发送</option>
                <option value="steer">引导当前任务</option>
              </Select>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              className="personal-send-button"
              busy={sending || busy}
              disabled={!available || !draft.text.trim() || storageError}
            >
              {draft.operationId ? '核实并重试' : draft.options?.steer ? '发送引导' : running ? '排队发送' : '发送'}
              <PaperPlaneRightIcon aria-hidden />
            </Button>
          </div>
        </div>
      </div>
      {currentCapture || currentDocument || draft.options?.steer ? (
        <div className="personal-composer-context-note">
          {draft.options?.steer ? <p>引导将更新当前任务目标，保留已有材料和用量，不扩大权限。</p> : null}
          {currentDocument && !draft.options?.contexts?.some(v => v.id === currentDocument.id) ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={frozenInput}
              onClick={() =>
                options({
                  ...draft.options,
                  kind: draft.options?.kind && draft.options.kind !== 'answer' ? draft.options.kind : 'research',
                  contexts: [
                    ...(draft.options?.contexts ?? []),
                    { id: currentDocument.id, title: currentDocument.title },
                  ].slice(-5),
                })
              }
            >
              附加当前文章
            </Button>
          ) : null}
          {currentCapture && !draft.options?.captures?.some(v => v.id === currentCapture.id) ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={frozenInput}
              onClick={() =>
                options({
                  ...draft.options,
                  kind: 'collect',
                  contexts: [],
                  captures: [
                    ...(draft.options?.captures ?? []),
                    { id: currentCapture.id, title: currentCapture.title },
                  ].slice(-5),
                })
              }
            >
              附加当前卡片
            </Button>
          ) : null}
          {currentDocument ? (
            <p>使用文章已保存版本，修订 {currentDocument.revision}；未提交编辑不作为上下文。</p>
          ) : null}
          {currentCapture ? <p>使用卡片已保存版本，修订 {currentCapture.revision}。</p> : null}
        </div>
      ) : null}
      {storageError ? (
        <div className="mx-auto mt-2 flex max-w-[840px] items-center gap-2 text-xs text-danger" role="alert">
          草稿尚未保存到本机。
          <Button size="sm" onClick={() => persist(draft)}>
            重试保存草稿
          </Button>
        </div>
      ) : null}
      {picker ? (
        <Dialog open onOpenChange={setPicker} aria-label="选择研究上下文" className="max-h-[85dvh] overflow-y-auto">
          <h2 className="text-lg font-semibold">选择研究文章</h2>
          <p className="text-sm text-muted">
            最多5篇，单篇最多64KiB。受理时冻结上下文；修改还会重新读取当前正文并核对修订。
          </p>
          <div className="flex gap-2">
            <Input
              aria-label="搜索研究文章"
              value={query}
              maxLength={200}
              onChange={event => setQuery(event.target.value)}
            />
            <Button busy={searching} onClick={() => void search()}>
              搜索
            </Button>
          </div>
          {searchError ? <p role="alert">搜索未完成，请重试。</p> : null}
          <div className="my-3 flex flex-col gap-2">
            {matches.map(item => (
              <Button
                key={item.id}
                className="min-h-14 justify-start whitespace-normal text-left"
                disabled={
                  (draft.options?.contexts?.length ?? 0) >= 5 ||
                  draft.options?.contexts?.some(value => value.id === item.id)
                }
                onClick={() =>
                  options({
                    ...draft.options,
                    contexts: [...(draft.options?.contexts ?? []), { id: item.id, title: item.title }],
                  })
                }
              >
                <span>
                  {item.title}
                  <small className="mt-1 block text-muted">{item.snippet}</small>
                </span>
              </Button>
            ))}
          </div>
          <Button onClick={() => setPicker(false)}>完成选择</Button>
        </Dialog>
      ) : null}
      <p className="personal-composer-hint">Enter 发送 · Shift+Enter 换行 · 关闭页面不会停止任务</p>
    </form>
  );
}
