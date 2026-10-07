import {
  AgentMessage,
  MessageBubble,
  MessageBubbleContent,
  MessageContent,
  MessageHeader,
} from '@dontskb/ui/agent-message';
import { AgentLoadingState, AgentResponse } from '@dontskb/ui/agent-response';
import { AgentScroller } from '@dontskb/ui/agent-scroller';
import { useMemo } from 'react';
import { Button } from '../../ui/button';
import { ContextItem } from './agent-context-item';
import { AgentMarkdown } from './agent-markdown';
import { AgentTaskPlan, AgentTaskSummary } from './agent-task-summary';
import { AgentTurnResult } from './agent-turn-result';
import { agentMessageViews, answerStage } from './agent-view-model';
import type { AgentPanelController } from './use-agent-panel-controller';
export function AgentConversation({ controller: c }: { controller: AgentPanelController }) {
  const { agent, snapshot, currentTask, currentTaskRun, active, props, input, sendFeedback } = c;
  const rows = useMemo(
    () => agentMessageViews(snapshot, agent.live, agent.responsePhases),
    [snapshot, agent.live, agent.responsePhases],
  );
  const keys = useMemo(() => rows.map(row => row.key), [rows]);
  return (
    <>
      {currentTask ? <AgentTaskSummary task={currentTask} /> : null}
      <AgentScroller
        positions={c.messagePositions.current}
        conversationId={agent.conversationId}
        rowsKey={keys}
        hasEarlier={!!snapshot?.nextMessageCursor}
        loadingEarlier={agent.loadingEarlier}
        earlierError={agent.earlierError}
        loadEarlier={agent.loadEarlier}
      >
        {agent.loadingConversation ? (
          <p role="status">正在读取当前会话…</p>
        ) : !rows.length && !sendFeedback ? (
          <section className="agent-empty py-5">
            <h2 className="text-xl font-medium">一起理清思路</h2>
            <p className="text-sm leading-6 text-muted">从一个问题、一个想法，或眼前这篇文章开始。</p>
            {(props.currentDocumentId
              ? ['解释这篇文章', '帮我精简这篇文章', '检索并补充资料']
              : ['搜索知识库中的相关内容', '帮我整理一个新想法', '搜索网页资料']
            ).map(text => (
              <Button
                key={text}
                variant="secondary"
                className="my-1 w-full justify-start text-left font-normal"
                onClick={() => {
                  agent.updateDraft({ text });
                  input.current?.focus();
                }}
              >
                {text}
              </Button>
            ))}
            <p className="text-xs leading-6 text-muted">引用文章或选中文字，让回答更贴近你的内容。</p>
          </section>
        ) : null}
        {currentTask ? (
          <AgentTaskPlan
            task={currentTask}
            artifacts={snapshot?.artifacts.filter(artifact => artifact.taskId === currentTask.id) ?? []}
            busy={agent.busy || !!active}
            onRefresh={() => void agent.refresh()}
            onResume={
              currentTask.status === 'blocked' && currentTaskRun
                ? () => void agent.resume(currentTaskRun.id)
                : undefined
            }
          />
        ) : null}
        {sendFeedback ? (
          <section className="agent-send-feedback" role="status">
            <p>
              {sendFeedback.phase === 'preparing'
                ? '正在准备发送…'
                : sendFeedback.phase === 'sending'
                  ? '正在发送请求…'
                  : '请求已接收，正在等待助手回复…'}
            </p>
            <p>{sendFeedback.draft.text.trim()}</p>
          </section>
        ) : null}
        {rows.map(row => (
          <AgentMessage
            key={row.key}
            from={row.role}
            aria-label={row.role === 'user' ? '你的消息' : '助手消息'}
            className="agent-message mb-6 min-w-0 text-sm [overflow-wrap:anywhere]"
            data-row-key={row.key}
            data-message-id={row.id}
            data-role={row.role}
            data-live={row.state !== 'final' || undefined}
          >
            <MessageContent className="w-full min-w-0">
              <MessageHeader className="agent-message-label mb-2 text-xs text-muted">
                {row.role === 'user' ? '你' : '助手'}
              </MessageHeader>
              <MessageBubble variant={row.role === 'user' ? 'soft' : 'ghost'}>
                <MessageBubbleContent
                  className={row.role === 'user' ? 'max-w-full bg-panel text-left' : 'w-full min-w-0'}
                >
                  {row.role === 'user' ? (
                    <AgentMarkdown text={row.text} />
                  ) : (
                    <AgentResponse
                      status={row.state === 'final' ? 'complete' : row.state === 'interrupted' ? 'error' : 'streaming'}
                      announce={false}
                      copyText={row.state === 'final' ? row.text : undefined}
                      showActions={row.state === 'final'}
                    >
                      <AgentMarkdown text={row.text} />
                    </AgentResponse>
                  )}
                </MessageBubbleContent>
              </MessageBubble>
              {row.role === 'assistant' && answerStage(row) ? (
                <p className="my-2 text-xs text-muted" role="status">
                  <AgentLoadingState>{answerStage(row)}</AgentLoadingState>
                </p>
              ) : null}
              {row.role === 'user' && row.contexts.length ? (
                <details className="agent-context-receipt my-2 text-xs text-muted">
                  <summary className="cursor-pointer py-2">已引用 {row.contexts.length} 项上下文</summary>
                  {row.contexts.map((context, index) => (
                    <ContextItem key={index} context={context} onOpen={props.onOpenDocument} />
                  ))}
                </details>
              ) : null}
              {row.role === 'assistant' && row.run ? (
                <AgentTurnResult
                  run={row.run}
                  proposals={snapshot?.proposals.filter(item => item.runId === row.run?.id) ?? []}
                  events={agent.events}
                  busy={agent.busy || !!active}
                  onOpenDocument={props.onOpenDocument}
                  onOpenProposal={item => {
                    void c.openAppliedProposal(item);
                  }}
                  onCancel={() => void agent.cancel(row.run!.id)}
                  onResume={() => void agent.resume(row.run!.id)}
                  onRefine={c.refineProposal}
                  onPreview={item => {
                    c.previewTrigger.current =
                      document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    c.setHighlightToken(value => value + 1);
                    if (c.previewId !== item.id) {
                      c.setPreviewFailed(false);
                      c.setPreviewReady(false);
                    }
                    c.setPreviewId(item.id);
                  }}
                />
              ) : null}
            </MessageContent>
          </AgentMessage>
        ))}
      </AgentScroller>
    </>
  );
}
