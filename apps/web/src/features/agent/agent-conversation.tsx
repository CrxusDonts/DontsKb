import { AgentMessage, MessageBubble, MessageBubbleContent, MessageContent } from '@dontskb/ui/agent-message';
import { AgentLoadingState, AgentResponse } from '@dontskb/ui/agent-response';
import { AgentScroller } from '@dontskb/ui/agent-scroller';
import {
  ArrowUpRightIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  PencilLineIcon,
  SparkleIcon,
  TextAlignLeftIcon,
} from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Button } from '../../ui/button';
import { responseIsCommentary } from './agent-activity-view';
import { AgentBusinessResult, businessResultCopy } from './agent-business-result';
import { ContextItem } from './agent-context-item';
import { AgentMarkdown } from './agent-markdown';
import { AgentQuestion } from './agent-question';
import { AgentRunActivity } from './agent-run-activity';
import { AgentTaskPlan } from './agent-task-summary';
import { AgentTurnResult } from './agent-turn-result';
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
          <section className="agent-empty">
            <span className="agent-empty-symbol" aria-hidden>
              <SparkleIcon size={24} weight="duotone" />
            </span>
            <p className="agent-empty-eyebrow">知识 · 写作 · 研究</p>
            <h2 className="m-0 text-lg font-medium leading-7">
              {props.currentDocumentId ? '从这篇文章开始' : '想从哪里开始？'}
            </h2>
            <p className="mt-2 mb-5 text-sm leading-6 text-muted">
              {props.currentDocumentId
                ? '读懂内容、查找资料，或准备一份修改建议。'
                : '查找你的知识，整理想法，继续写作。'}
            </p>
            <div className="grid gap-1">
              {(props.currentDocumentId
                ? [
                    {
                      label: '解释这篇文章',
                      description: '理清重点与概念',
                      text: '解释这篇文章',
                      mode: 'ask' as const,
                      icon: TextAlignLeftIcon,
                    },
                    {
                      label: '精简文章',
                      description: '生成可审阅的修改',
                      text: '帮我精简这篇文章',
                      mode: 'edit' as const,
                      icon: PencilLineIcon,
                    },
                    {
                      label: '查找补充资料',
                      description: '带来源的延伸阅读',
                      text: '检索并补充资料',
                      mode: 'research' as const,
                      icon: GlobeIcon,
                    },
                  ]
                : [
                    {
                      label: '搜索知识库',
                      description: '从已有文章寻找答案',
                      text: '搜索知识库中的相关内容',
                      mode: 'ask' as const,
                      icon: MagnifyingGlassIcon,
                    },
                    {
                      label: '整理一个想法',
                      description: '把零散想法写清楚',
                      text: '帮我整理一个新想法',
                      mode: 'ask' as const,
                      icon: PencilLineIcon,
                    },
                    {
                      label: '搜索网页资料',
                      description: '检索并核对公开来源',
                      text: '搜索网页资料',
                      mode: 'research' as const,
                      icon: GlobeIcon,
                    },
                  ]
              ).map(({ label, description, text, mode, icon: Icon }) => (
                <Button
                  key={text}
                  aria-label={label}
                  aria-description={description}
                  variant="ghost"
                  className="agent-suggestion w-full justify-start gap-3 rounded-[10px] border-subtle bg-raised px-3 text-sm font-normal"
                  onClick={() => {
                    agent.updateDraft({
                      text,
                      mode,
                      ...(mode === 'edit' && props.currentDocumentId
                        ? { editTargetDocumentId: props.currentDocumentId }
                        : {}),
                    });
                    input.current?.focus();
                  }}
                >
                  <Icon size={16} aria-hidden />
                  <span className="agent-suggestion-copy">
                    <strong>{label}</strong>
                    <small>{description}</small>
                  </span>
                  <ArrowUpRightIcon size={14} className="ml-auto text-subtle" aria-hidden />
                </Button>
              ))}
            </div>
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
              <MessageContent className="agent-message-content w-full min-w-0">
                {row.role === 'assistant' && row.run ? (
                  <AgentRunActivity
                    run={row.run}
                    events={agent.events}
                    onOpenDocument={props.onOpenDocument}
                    diagnostics={false}
                    showCommentary={purpose === 'chat'}
                  />
                ) : null}
                <MessageBubble variant={row.role === 'user' ? 'soft' : 'ghost'}>
                  <MessageBubbleContent
                    className={row.role === 'user' ? 'agent-user-bubble' : 'agent-answer-bubble w-full min-w-0'}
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
                        className={!toolCommentary && row.text ? 'agent-answer-card' : undefined}
                        contentClassName="agent-answer-content"
                        actionsClassName="agent-response-actions"
                        status={
                          row.state === 'final' ? 'complete' : row.state === 'interrupted' ? 'error' : 'streaming'
                        }
                        announce={false}
                        copyText={copyText}
                        showActions={!!copyText}
                      >
                        {!toolCommentary && row.text ? (
                          <h3 className="agent-answer-title">{purpose === 'chat' ? '回答与依据' : '整理结果'}</h3>
                        ) : null}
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
