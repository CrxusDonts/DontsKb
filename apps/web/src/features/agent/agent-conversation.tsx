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
import { AgentQuestion } from './agent-question';
import { AgentBusinessResult, businessResultCopy } from './agent-business-result';
import { agentMessageViews, answerStage } from './agent-view-model';
import type { AgentPanelController } from './use-agent-panel-controller';
export function AgentConversation({ controller: c }: { controller: AgentPanelController }) {
  const { agent, snapshot, active, props, input, sendFeedback } = c;
  const purpose = snapshot?.conversation.purpose ?? 'chat';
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
                  agent.updateDraft({
                    text,
                    mode: text.includes('精简') ? 'edit' : text.includes('资料') ? 'research' : 'ask',
                    ...(text.includes('精简') && props.currentDocumentId
                      ? { editTargetDocumentId: props.currentDocumentId }
                      : {}),
                  });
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
            purpose === 'chat' &&
            row.state !== 'final' &&
            !!row.run &&
            responseIsCommentary(row.run, agent.events, row.text);
          const ownerTask = snapshot?.tasks.find(task => task.id === row.run?.taskId);
          const latestRunId = ownerTask?.runId ?? snapshot?.runs.filter(run => run.taskId === ownerTask?.id).at(-1)?.id;
          const superseded = purpose !== 'chat' && !!latestRunId && latestRunId !== row.run?.id;
          const copyText =
            row.state === 'final' &&
            (purpose === 'chat' ||
              (!superseded && row.run?.status === 'completed' && (!task || task.status === 'completed')))
              ? businessResultCopy(purpose, row.text)
              : undefined;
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
                <MessageBubble variant={row.role === 'user' ? 'soft' : 'ghost'}>
                  <MessageBubbleContent
                    className={
                      row.role === 'user' ? 'agent-user-bubble max-w-full bg-panel text-left' : 'w-full min-w-0'
                    }
                  >
                    {row.role === 'user' ? (
                      purpose === 'chat' ? (
                        <AgentMarkdown text={row.text} />
                      ) : (
                        <p className="m-0 leading-6">
                          {purpose === 'blog_metadata'
                            ? '整理这篇文章的博客发布信息。'
                            : '阅读收集材料，生成摘要与整理建议。'}
                        </p>
                      )
                    ) : (
                      <AgentResponse
                        actionsClassName="agent-response-actions"
                        status={
                          row.state === 'final' ? 'complete' : row.state === 'interrupted' ? 'error' : 'streaming'
                        }
                        announce={false}
                        copyText={copyText}
                        showActions={!!copyText}
                      >
                        {!toolCommentary ? (
                          <AgentBusinessResult
                            purpose={purpose}
                            text={row.text}
                            state={row.state}
                            status={row.run?.status}
                            taskStatus={task?.status}
                            superseded={superseded}
                            request={
                              purpose === 'chat'
                                ? undefined
                                : snapshot?.messages.find(
                                    message => message.role === 'user' && message.runId === row.run?.id,
                                  )?.text
                            }
                          />
                        ) : null}
                      </AgentResponse>
                    )}
                  </MessageBubbleContent>
                </MessageBubble>
                {purpose === 'chat' && row.role === 'assistant' && !toolCommentary && answerStage(row) ? (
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
                    restartRequired={task?.check?.blocker?.needsNewInteraction === true}
                    onRestart={() => {
                      if (task && row.run) void c.restartEdit(task, row.run);
                    }}
                    onReject={item => {
                      void agent.act(async () => {
                        await agent.decide(item, false);
                        await agent.refresh();
                      });
                    }}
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
                {task ? (
                  <AgentQuestion
                    task={task}
                    busy={agent.busy || !!active}
                    onReply={text => {
                      agent.updateDraft({
                        replyToTaskId: task.id,
                        ...(text ? { text: c.draft.text.trim() ? `${c.draft.text}\n${text}` : text } : {}),
                      });
                      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
                    }}
                  />
                ) : null}
                {task &&
                (task.structured ||
                  task.progress.length ||
                  task.status === 'blocked' ||
                  snapshot?.artifacts.some(item => item.taskId === task.id)) ? (
                  <details
                    className="agent-task-details my-3 w-full min-w-0 text-xs text-muted"
                    data-scroll-anchor={`task:${task.id}:details`}
                  >
                    <summary className="cursor-pointer py-2">任务计划与材料</summary>
                    <AgentTaskPlan
                      task={task}
                      artifacts={snapshot?.artifacts.filter(item => item.taskId === task.id) ?? []}
                      purpose={purpose}
                      loadArtifact={(artifact, signal) =>
                        agent.readArtifact(snapshot!.conversation.id, artifact, signal)
                      }
                    />
                  </details>
                ) : null}
                {row.role === 'assistant' && row.run ? (
                  <AgentRunActivity
                    run={row.run}
                    events={agent.events}
                    onOpenDocument={props.onOpenDocument}
                    diagnostics={false}
                    showCommentary={purpose === 'chat'}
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
