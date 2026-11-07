import { Button } from '@dontskb/ui/button';
import { Dialog } from '@dontskb/ui/dialog';
import { Textarea } from '@dontskb/ui/textarea';
import { useState } from 'react';
import type { ActionOutcome } from './operation-outcome';
export function QueuedTaskEditor({
  initialGoal,
  pending,
  busy,
  save,
  close,
}: {
  initialGoal: string;
  pending: string | null;
  busy: boolean;
  save: (goal: string) => Promise<ActionOutcome>;
  close: () => void;
}) {
  const [goal, setGoal] = useState(pending ?? initialGoal);
  const [frozen, setFrozen] = useState(pending !== null);
  const [sending, setSending] = useState(false);
  async function commit() {
    if (sending || busy) return;
    setSending(true);
    setFrozen(true);
    try {
      const result = await save(goal);
      if (result === 'acknowledged') close();
      else if (result === 'rejected') setFrozen(false);
    } finally {
      setSending(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
      aria-label="编辑排队目标"
    >
      <h2 className="text-lg font-semibold">编辑排队目标</h2>
      <Textarea
        aria-label="新的排队目标"
        value={goal}
        maxLength={18000}
        readOnly={frozen}
        onChange={event => {
          if (!frozen) setGoal(event.target.value);
        }}
      />
      {frozen ? (
        <p role="status" className="text-xs text-muted">
          上次编辑尚未确认，输入已冻结。核实完成前不能替换目标。
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <Button disabled={busy || sending || !goal.trim()} onClick={() => void commit()}>
          {frozen ? '核实上次编辑' : '保存排队目标'}
        </Button>
        <Button onClick={close}>关闭</Button>
      </div>
    </Dialog>
  );
}
