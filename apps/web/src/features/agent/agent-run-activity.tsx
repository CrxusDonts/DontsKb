import { AgentActivity, type AgentActivityItem } from '@dontskb/ui/agent-activity';
import { AgentToolResult } from '@dontskb/ui/agent-tool-result';
import { CheckIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { activityGroups, toolDescription, toolResultDetails } from './agent-activity-view';
import { AgentExecutionDetails, AgentStepFailure, stepErrors } from './agent-execution-details';
import { executionStepLabels } from './agent-execution-labels';
import { AgentMarkdown } from './agent-markdown';
import { AgentStepSummary } from './agent-step-summary';
import { AgentSources } from './agent-sources';
import { sourcesFrom } from './agent-source-view';
import type { AgentEvent, AgentSnapshot } from './agent-types';

function ToolStep({
  step,
  running,
  onOpenDocument,
  anchorKey,
}: {
  step: Record<string, unknown>;
  running: boolean;
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
  anchorKey: string;
}) {
  const [open, setOpen] = useState(false);
  const raw = String(step.status);
  const status = ['completed', 'success'].includes(raw)
    ? 'success'
    : raw === 'failed'
      ? 'error'
      : raw === 'cancelled'
        ? 'cancelled'
        : running
          ? 'running'
          : 'interrupted';
  const name = executionStepLabels[String(step.name)] ?? '工具操作';
  const description = toolDescription(step);
  const result = toolResultDetails(step);
  return (
    <div className="agent-tool-step" data-scroll-anchor={anchorKey}>
      <AgentToolResult
        tool=""
        title={name}
        status={status}
        open={open}
        onOpenChange={setOpen}
        collapseOnComplete={false}
        maxHeight={null}
      >
        <div role="region" aria-label={`${name}结果`}>
          {description.target ? <p className="mt-0">{description.target}</p> : null}
          {description.result ? <p>{description.result}</p> : null}
          {result.excerpt ? <p className="whitespace-pre-wrap">{result.excerpt}</p> : null}
          {result.items.map((item, index) => (
            <div key={index} className="my-2">
              {item.title ? <strong>{item.title}</strong> : null}
              {item.excerpt ? <p className="mt-1 whitespace-pre-wrap">{item.excerpt}</p> : null}
            </div>
          ))}
          {result.partial ? <p className="text-xs text-muted">这里只展示部分结果。</p> : null}
          <AgentSources sources={sourcesFrom([step])} onOpenDocument={onOpenDocument} />
        </div>
        {status === 'error' ? (
          <p className="text-danger">{stepErrors[String(step.failureCode ?? step.errorCode)] ?? '操作未能完成。'}</p>
        ) : null}
        <details className="agent-technical-details">
          <summary>技术详情</summary>
          <AgentStepSummary title="输入" value={step.inputSummary} />
          <AgentStepSummary title="结果" value={step.resultSummary} />
          {typeof step.durationMs === 'number' ? <p>耗时：{(step.durationMs / 1000).toFixed(1)} 秒</p> : null}
          {typeof step.errorCode === 'string' ? (
            <AgentStepFailure
              code={step.errorCode}
              detail={
                step.failureDetail && typeof step.failureDetail === 'object'
                  ? (step.failureDetail as Record<string, unknown>)
                  : null
              }
            />
          ) : null}
        </details>
      </AgentToolResult>
      {description.target || description.result ? (
        <p className="agent-tool-summary m-0 pl-6 text-xs leading-5 text-muted">
          {[description.target, description.result].filter(Boolean).join(' · ')}
        </p>
      ) : null}
    </div>
  );
}

function ToolGroup({
  group,
  running,
  onOpenDocument,
  showCommentary,
  anchorKey,
}: {
  group: ReturnType<typeof activityGroups>[number];
  running: boolean;
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
  showCommentary: boolean;
  anchorKey: string;
}) {
  const [open, setOpen] = useState(false);
  const active = [...group.steps].reverse().find(step => ['started', 'running'].includes(String(step.status)));
  const failures = group.steps.filter(step => step.status === 'failed').length;
  const label =
    running && active
      ? `${executionStepLabels[String(active.name)] ?? '正在处理'}…`
      : `${group.steps.length} 项操作${failures ? ` · ${failures} 项失败尝试` : ''}`;
  const items: AgentActivityItem[] = group.steps.map((step, index) => ({
    id: String(step.spanId ?? index),
    type: 'text',
    content: (
      <ToolStep
        step={step}
        running={running}
        onOpenDocument={onOpenDocument}
        anchorKey={`${anchorKey}:step:${String(step.spanId ?? index)}`}
      />
    ),
  }));
  return (
    <div className="agent-tool-group my-3" data-activity-group={group.id} data-scroll-anchor={anchorKey}>
      {showCommentary && group.commentary ? (
        <div className="agent-commentary mb-2 text-sm leading-6">
          <AgentMarkdown text={group.commentary} />
          {group.truncated ? <p className="text-xs text-muted">这里只保留部分过程说明。</p> : null}
        </div>
      ) : null}
      {items.length ? (
        <AgentActivity
          className="agent-execution-card"
          items={items}
          status={running && active ? 'working' : 'complete'}
          activeLabel={`${label} · 查看过程`}
          summary={`执行链追溯 · ${label} · 查看过程`}
          open={open}
          onOpenChange={setOpen}
          collapseOnComplete={false}
          maxHeight={null}
        />
      ) : null}
      {!open && group.steps.length ? (
        <ol className="agent-execution-overview" aria-label="执行记录摘要">
          {group.steps.slice(0, 3).map((step, index) => {
            const completed = ['completed', 'success'].includes(String(step.status));
            const failed = step.status === 'failed';
            const current = running && ['started', 'running'].includes(String(step.status));
            const description = toolDescription(step);
            return (
              <li
                key={String(step.spanId ?? index)}
                data-state={completed ? 'success' : failed ? 'error' : current ? 'running' : 'interrupted'}
              >
                <span className="agent-execution-dot" aria-hidden>
                  {completed ? <CheckIcon size={10} /> : failed ? <XIcon size={10} /> : <CircleNotchIcon size={10} />}
                </span>
                <div>
                  <div className="agent-execution-overview-heading">
                    <strong>{executionStepLabels[String(step.name)] ?? '工具操作'}</strong>
                    <span>{completed ? '已完成' : failed ? '失败' : current ? '运行中' : '未完成'}</span>
                  </div>
                  {description.target || description.result ? (
                    <p>{[description.target, description.result].filter(Boolean).join(' · ')}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
          {group.steps.length > 3 ? (
            <li className="agent-execution-more">还有 {group.steps.length - 3} 项操作，展开查看过程</li>
          ) : null}
        </ol>
      ) : null}
    </div>
  );
}

export function AgentRunActivity({
  run,
  events,
  onOpenDocument,
  diagnostics = true,
  showCommentary = true,
}: {
  run: AgentSnapshot['runs'][number];
  events: AgentEvent[];
  onOpenDocument?: ((id: string, blockId?: string) => void) | undefined;
  diagnostics?: boolean;
  showCommentary?: boolean;
}) {
  const groups = activityGroups(run, events);
  return (
    <div className="agent-run w-full min-w-0 text-xs text-muted">
      {groups.map(group => (
        <ToolGroup
          key={group.id}
          group={group}
          running={run.status === 'running'}
          onOpenDocument={onOpenDocument}
          showCommentary={showCommentary}
          anchorKey={`run:${run.id}:group:${group.id}`}
        />
      ))}
      {diagnostics ? (
        <details className="agent-model-diagnostics mt-2">
          <summary className="cursor-pointer py-2">运行诊断</summary>
          <AgentExecutionDetails run={run} events={events} onOpenDocument={onOpenDocument} modelsOnly />
        </details>
      ) : null}
    </div>
  );
}
