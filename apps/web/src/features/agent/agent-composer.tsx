import { AgentPrompt } from '@dontskb/ui/agent-prompt';
import { XIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../ui/button';
import { Combobox } from '../../ui/combobox';
import { AgentAttachments } from './agent-attachments';
import { ContextItem } from './agent-context-item';
import type { AgentPanelController } from './use-agent-panel-controller';
export function AgentComposer({ controller: c }: { controller: AgentPanelController }) {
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
    <AgentPrompt
      value={draft.text}
      textareaRef={input}
      onChange={event => agent.updateDraft({ text: event.target.value })}
      maxLength={16000}
      aria-label="给助手的问题"
      placeholder="问点什么，或描述你想做的修改…"
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
      }}
      onSubmit={() => {
        if (!composing.current) void agent.send();
      }}
      sending={agent.busy}
      canSend={canSend}
      onStop={active?.status === 'running' ? () => void agent.cancel(active.id) : undefined}
      context={
        <>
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
          {draft.contexts.length ? (
            <div className="agent-context-list mb-2 flex max-h-30 flex-wrap gap-1.5 overflow-auto">
              {draft.contexts.map((context, index) => (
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
                    onClick={() =>
                      agent.updateDraft({
                        contexts: draft.contexts.filter((_, position) => position !== index),
                      })
                    }
                  >
                    <XIcon size={16} />
                  </Button>
                </div>
              ))}
            </div>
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
              <Button variant="ghost" type="button" onClick={() => agent.updateDraft({ refineProposalId: undefined })}>
                取消继续调整
              </Button>
              <p>保留上一版，新建议仍需确认后才会应用。</p>
            </div>
          ) : pending.length ? (
            <p className="agent-muted text-xs leading-relaxed text-muted">
              发送其他要求会放弃待确认提案。要保留修改基础，请先选择“继续调整”。
            </p>
          ) : null}
        </>
      }
      actions={
        <>
          {' '}
          <AgentAttachments
            canAttachArticle={!!props.currentDocumentId}
            disabled={draft.contexts.length + agent.uploads.length >= 12}
            onArticle={attachArticle}
            onFile={file => {
              void agent.uploadFile(file);
            }}
          />
        </>
      }
      modelControl={
        <>
          {' '}
          <span className="sr-only" id={modelDescriptionId}>
            {models.find(model => model.id === selectedModel)?.name}
          </span>
          <Combobox
            className="agent-model-select w-full min-w-0 text-xs"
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
  );
}
