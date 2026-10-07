import { AgentMessage, MessageBubble, MessageBubbleContent, MessageContent } from '@dontskb/ui/agent-message';
import { AgentLoadingState, AgentResponse } from '@dontskb/ui/agent-response';
import { AgentScroller } from '@dontskb/ui/agent-scroller';
import { useMemo } from 'react';
import { Button } from '../../ui/button';
import { ContextItem } from './agent-context-item';
import { AgentMarkdown } from './agent-markdown';
import { AgentTaskPlan } from './agent-task-summary';
import { AgentRunActivity } from './agent-run-activity';
import { responseIsCommentary } from './agent-activity-view';
import { AgentTurnResult } from './agent-turn-result';
import { agentMessageViews, answerStage } from './agent-view-model';
import type { AgentPanelController } from './use-agent-panel-controller';
export function AgentConversation({ controller: c }: { controller: AgentPanelController }) {
  const { agent, snapshot, active, props, input, sendFeedback } = c;
  const rows = useMemo(
    () => agentMessageViews(snapshot, agent.live, agent.responsePhases),
    [snapshot, agent.live, agent.responsePhases],
  );
  const keys = useMemo(() => rows.map(row => row.key), [rows]);
  return (
    <>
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
          <section className="agent-empty py-3">
            <h2 className="text-xl font-medium">一起理清思路</h2>
            <p className="text-sm leading-6 text-muted">从一个问题、一个想法，或眼前这篇文章开始。</p>
            {(props.currentDocumentId
              ? ['解释这篇文章', '帮我精简这篇文章', '检索并补充资料']
              : ['搜索知识库中的相关内容', '帮我整理一个新想法', '搜索网页资料']
            ).map(text => (
              <Button
                key={text}
                variant="secondary"
                className="m-1 w-auto justify-center text-center text-xs font-normal"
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
        {rows.map(row => {
          const task =
            row.role === 'assistant' && row.run
              ? snapshot?.tasks.find(
                  task =>
                    (task.runId ?? snapshot.runs.filter(run => run.taskId === task.id).at(-1)?.id) === row.run!.id,
                )
              : undefined;
          const toolCommentary =
            row.state !== 'final' && !!row.run && responseIsCommentary(row.run, agent.events, row.text);
          const ownerTask = snapshot?.tasks.find(task => task.id === row.run?.taskId);
          return (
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
                {task ? (
                  <AgentTaskPlan
                    task={task}
                    artifacts={snapshot?.artifacts.filter(item => item.taskId === task.id) ?? []}
                  />
                ) : null}
                {row.role === 'assistant' && row.run ? (
                  <AgentRunActivity
                    run={row.run}
                    events={agent.events}
                    onOpenDocument={props.onOpenDocument}
                    diagnostics={false}
                  />
                ) : null}
                <MessageBubble variant={row.role === 'user' ? 'soft' : 'ghost'}>
                  <MessageBubbleContent
                    className={
                      row.role === 'user' ? 'agent-user-bubble max-w-full bg-panel text-left' : 'w-full min-w-0'
                    }
                  >
                    {row.role === 'user' ? (
                      <AgentMarkdown text={row.text} />
                    ) : (
                      <AgentResponse
                        actionsClassName="agent-response-actions"
                        status={
                          row.state === 'final' ? 'complete' : row.state === 'interrupted' ? 'error' : 'streaming'
                        }
                        announce={false}
                        copyText={row.state === 'final' ? row.text : undefined}
                        showActions={row.state === 'final'}
                      >
                        {!toolCommentary ? <AgentMarkdown text={row.text} /> : null}
                      </AgentResponse>
                    )}
                  </MessageBubbleContent>
                </MessageBubble>
                {row.role === 'assistant' && !toolCommentary && answerStage(row) ? (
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
                    includeActivity={false}
                    blocked={task?.status === 'blocked'}
                    canResume={
                      ownerTask?.status !== 'completed' &&
                      (!ownerTask?.runId || ownerTask.runId === row.run.id) &&
                      !snapshot?.runs.some(run => run.resumedFrom === row.run!.id)
                    }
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
                      c.setReviewChatOpen(false);
                      requestAnimationFrame(() =>
                        c.root.current?.querySelector<HTMLElement>('.agent-review h2')?.focus({ preventScroll: true }),
                      );
                    }}
                  />
                ) : null}
              </MessageContent>
            </AgentMessage>
          );
        })}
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
      </AgentScroller>
    </>
  );
}
