import { AgentPrompt } from '@dontskb/ui/agent-prompt';
import { XIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button } from '../../ui/button';
import { Combobox } from '../../ui/combobox';
import { PagePicker } from '../../ui/page-picker';
import { SegmentedControl } from '../../ui/segmented-control';
import { AgentAttachments } from './agent-attachments';
import { ContextItem } from './agent-context-item';
import { AgentMaterialPicker } from './agent-material-picker';
import type { AgentPanelController } from './use-agent-panel-controller';
export function AgentComposer({ controller: c }: { controller: AgentPanelController }) {
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const modeDescriptionId = useId();
  const modeLabels = { ask: '问知识', edit: '改内容', research: '做研究' } as const;
  const targets = [
    ...new Map(c.contexts.filter(context => context.documentId).map(context => [context.documentId, context])).values(),
  ];
  const {
    agent,
    draft,
    snapshot,
    props,
    input,
    composing,
    canSend,
    models,
    selectedModel,
    modelDescriptionId,
    unsupportedImage,
    pending,
    attachArticle,
    active,
  } = c;
  if (snapshot?.conversation.purpose && snapshot.conversation.purpose !== 'chat') {
    const context = snapshot.messages.flatMap(message => message.contexts).find(item => item.documentId);
    return (
      <section
        className="shrink-0 border-t border-subtle px-4 py-3 text-xs leading-6 text-muted"
        aria-label="功能任务操作"
      >
        <p className="m-0">
          {snapshot.conversation.purpose === 'blog_metadata'
            ? '这是博客发布信息整理记录。请回到文章的发布窗口检查或重新整理，确认后再发布。'
            : '这是收集整理记录。请到收集箱查看、重试或采用结果。'}
        </p>
        {active?.status === 'running' ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label="停止"
            disabled={agent.busy}
            onClick={() => void agent.cancel(active.id)}
          >
            停止任务
          </Button>
        ) : null}
        {snapshot.conversation.purpose === 'capture_enrichment' ? (
          <Link to="/captures">打开收集箱</Link>
        ) : context?.documentId && props.onOpenDocument ? (
          <Button variant="ghost" size="sm" onClick={() => void props.onOpenDocument?.(context.documentId!)}>
            打开来源文章
          </Button>
        ) : null}
      </section>
    );
  }
  return (
    <section className="agent-composer-dock" aria-label="助手输入">
      <div className="agent-mode-tabs" aria-describedby={modeDescriptionId}>
        <SegmentedControl
          label="助手工作方式"
          value={c.mode}
          disabled={!!draft.replyToTaskId}
          items={Object.entries(modeLabels).map(([value, label]) => ({ value, label }))}
          onChange={mode => {
            if (mode !== 'ask' && mode !== 'edit' && mode !== 'research') return;
            agent.updateDraft({
              mode,
              editTargetDocumentId: mode === 'edit' ? (c.editTarget ?? props.currentDocumentId) : undefined,
              ...(mode !== 'edit' ? { refineProposalId: undefined } : {}),
            });
          }}
        />
      </div>
      <AgentPrompt
        className="agent-input-box"
        value={draft.text}
        textareaRef={input}
        onChange={event => agent.updateDraft({ text: event.target.value })}
        maxLength={16000}
        aria-label="给助手的问题"
        placeholder={
          draft.replyToTaskId
            ? '补充你的回答…'
            : c.mode === 'edit'
              ? '描述你想修改的内容…'
              : c.mode === 'research'
                ? '想研究什么？可以附上参考资料…'
                : '问点什么…'
        }
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onSubmit={() => {
          if (!composing.current) void c.send();
        }}
        sending={agent.busy}
        canSend={canSend}
        onStop={active?.status === 'running' ? () => void agent.cancel(active.id) : undefined}
        context={
          <>
            <div className="agent-composer-scope">
              <p
                id={modeDescriptionId}
                className={
                  c.mode === 'edit' || draft.replyToTaskId
                    ? 'agent-composer-scope-copy m-0 text-xs leading-5 text-muted'
                    : 'sr-only'
                }
                role="status"
              >
                {draft.replyToTaskId
                  ? '回答助手的问题，将继续原任务。'
                  : c.mode === 'edit'
                    ? c.contexts.some(item => item.documentId === c.editTarget && item.kind === 'selection')
                      ? '仅修改选中文字；生成建议后由你确认。'
                      : c.editTarget
                        ? `仅修改《${c.contexts.find(item => item.documentId === c.editTarget)?.title ?? '目标文章'}》；其他材料只供参考。`
                        : '请选择要修改的文章。'
                    : c.mode === 'research'
                      ? '综合所选材料并给出来源；不会修改文章。'
                      : '阅读与回答；不会修改文章。'}
              </p>
              {c.mode === 'edit' && targets.length > 1 && !draft.refineProposalId && !draft.replyToTaskId ? (
                <PagePicker
                  aria-label="要修改的文章"
                  value={c.editTarget ?? ''}
                  onValueChange={editTargetDocumentId => agent.updateDraft({ editTargetDocumentId })}
                >
                  <option value="">选择修改目标…</option>
                  {targets.map(item => (
                    <option key={item.documentId} value={item.documentId}>
                      {item.title ?? '无标题'}
                    </option>
                  ))}
                </PagePicker>
              ) : null}
            </div>
            {materialsOpen ? (
              <div className="mb-3 rounded-lg border border-subtle p-3">
                <div className="flex justify-between">
                  <h3 className="m-0 text-xs font-medium">参考材料</h3>
                  <Button variant="ghost" size="sm" aria-label="关闭材料选择" onClick={() => setMaterialsOpen(false)}>
                    完成选择
                  </Button>
                </div>
                <AgentMaterialPicker controller={c} />
              </div>
            ) : null}
            {draft.selectionPreparing || c.preparingEdit ? (
              <p role="status" className="text-xs text-muted">
                正在同步当前稿并核对修改范围…
              </p>
            ) : null}
            {draft.selectionError && c.mode === 'edit' ? (
              <p role="alert" className="text-xs text-danger">
                {draft.selectionError}
              </p>
            ) : null}
            {agent.uploads.map(upload => (
              <div
                className="agent-upload mb-2 rounded-lg border border-subtle p-2 text-xs [overflow-wrap:anywhere]"
                key={upload.id}
              >
                <span>
                  {upload.file.name} · {upload.status === 'uploading' ? '正在上传…' : '上传失败'}
                </span>
                {upload.status === 'uploading' ? (
                  <progress className="block w-full accent-[var(--accent)]" aria-label={`上传 ${upload.file.name}`} />
                ) : (
                  <>
                    <p role="alert">{upload.error}</p>
                    <Button variant="ghost" type="button" onClick={() => agent.retryUpload(upload.id)}>
                      重试上传
                    </Button>
                  </>
                )}
                <Button variant="ghost" type="button" onClick={() => agent.removeUpload(upload.id)}>
                  {upload.status === 'uploading' ? '取消上传' : '移除附件'}
                </Button>
              </div>
            ))}
            {c.contexts.length && !draft.replyToTaskId ? (
              <div
                className="agent-context-list mb-2 flex max-h-30 flex-wrap gap-1.5 overflow-auto"
                aria-label="本次参考材料"
              >
                {c.contexts.map((context, index) => (
                  <div
                    key={index}
                    className="agent-context-chip flex max-w-full items-start gap-1 rounded-md border border-subtle bg-panel/60 pl-2 text-xs [&>details]:min-w-0 [&>details]:flex-1 [&>button]:shrink-0"
                  >
                    <ContextItem context={context} onOpen={props.onOpenDocument} />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 min-h-7"
                      type="button"
                      aria-label={`移除${context.title ?? '上下文'}`}
                      onClick={() => c.removeContext(context)}
                    >
                      <XIcon size={16} />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
            {draft.replyToTaskId ? (
              <Button size="sm" variant="ghost" onClick={() => agent.updateDraft({ replyToTaskId: undefined })}>
                取消回答，开始新问题
              </Button>
            ) : null}

            {unsupportedImage ? <p role="alert">当前模型不支持图片，请移除图片附件或选择支持图片的模型。</p> : null}
            {!models.length ? (
              <p>
                先配置一个模型连接。
                <Link
                  className="text-accent underline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                  to="/settings"
                >
                  前往设置
                </Link>
                ，已输入内容会保留。
              </p>
            ) : null}
            {draft.refineProposalId ? (
              <div className="agent-refinement-context m-1 rounded-lg bg-panel p-2 text-xs text-muted">
                <span>
                  继续调整：
                  {snapshot?.proposals.find(item => item.id === draft.refineProposalId)?.summary ?? '已选提案'}
                </span>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => agent.updateDraft({ refineProposalId: undefined })}
                >
                  取消继续调整
                </Button>
                <p>保留上一版，新建议仍需确认后才会应用。</p>
              </div>
            ) : pending.length ? (
              <p className="agent-muted text-xs leading-relaxed text-muted">
                已有待确认建议。普通提问会保留建议；修改这一版请先选择“继续调整”。
              </p>
            ) : null}
          </>
        }
        actions={
          <>
            <AgentAttachments
              canAttachArticle={!!props.currentDocumentId}
              disabled={!!draft.replyToTaskId || c.contexts.length + agent.uploads.length >= 12}
              onPages={() => setMaterialsOpen(value => !value)}
              onArticle={attachArticle}
              onFile={file => {
                void agent.uploadFile(file);
              }}
            />
          </>
        }
        modelControl={
          <>
            <span className="sr-only" id={modelDescriptionId}>
              {models.find(model => model.id === selectedModel)?.name}
            </span>
            <Combobox
              className="agent-model-select w-full min-w-0 text-xs"
              size="sm"
              showSearchIcon={false}
              variant="ghost"
              aria-label="选择助手模型"
              aria-describedby={modelDescriptionId}
              value={selectedModel}
              disabled={!models.length}
              onValueChange={modelId => agent.updateDraft({ modelId })}
            >
              {!models.length ? (
                <option value="">未配置模型</option>
              ) : (
                models.map(model => (
                  <option key={`${model.connectionName}:${model.id}`} value={model.id}>
                    {model.name}
                  </option>
                ))
              )}
            </Combobox>
          </>
        }
      />
    </section>
  );
}
