import { AgentApproval } from '@dontskb/ui/agent-approval';
import { Button } from '../../ui/button';
import type { AgentSnapshot } from './agent-types';

export type QuestionTask = AgentSnapshot['tasks'][number];
export function AgentQuestion({
  task,
  busy,
  onReply,
}: {
  task: QuestionTask;
  busy: boolean;
  onReply: (text?: string) => void;
}) {
  if (task.status !== 'waiting_input' || !task.question) return null;
  return (
    <AgentApproval
      status="pending"
      showHeader={false}
      summary="需要你补充"
      className="agent-question my-4"
      details={
        <>
          <p className="mt-0 text-xs text-muted">需要你补充 · 回答后继续这项任务</p>
          <h3 className="m-0 text-sm leading-6 font-medium">{task.question.prompt}</h3>
        </>
      }
      actions={
        <>
          {task.question.options?.map(option => (
            <Button key={option.id} variant="secondary" size="sm" disabled={busy} onClick={() => onReply(option.label)}>
              {option.label}
            </Button>
          ))}
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onReply()}>
            输入回答
          </Button>
        </>
      }
    />
  );
}
