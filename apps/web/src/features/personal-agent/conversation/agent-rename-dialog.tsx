import { Button } from '../cuelark/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle, DialogTrigger } from '../cuelark/dialog';
import { Input } from '../cuelark/input';
import { Tooltip, TooltipTrigger, TooltipContent } from '../cuelark/tooltip';
import { Pencil } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';

export function AgentRenameDialog({ title, onSave }: { title: string; onSave: (title: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const savingRef = useRef(false);
  const inputId = useId();
  const feedbackId = useId();
  const nextTitle = draft.trim();
  const tooLong = [...nextTitle].length > 80;
  const canSave = !!nextTitle && !tooLong && (nextTitle !== title || failed);

  async function save() {
    if (!canSave || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await onSave(nextTitle);
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (savingRef.current) return;
        if (next) {
          setDraft(title);
          setFailed(false);
        }
        setOpen(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="重命名对话">
              <Pencil aria-hidden />
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">重命名对话</TooltipContent>
      </Tooltip>
      <DialogContent
        size="sm"
        showClose={false}
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (savingRef.current || isImeComposing(event)) event.preventDefault();
        }}
      >
        <DialogTitle>重命名对话</DialogTitle>
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-2">
            <label htmlFor={inputId}>对话标题</label>
            <Input
              id={inputId}
              value={draft}
              readOnly={saving}
              aria-invalid={tooLong || undefined}
              aria-describedby={tooLong || failed ? feedbackId : undefined}
              onChange={event => {
                setDraft(event.target.value);
                setFailed(false);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
              }}
            />
            {(tooLong || failed) && (
              <p id={feedbackId} role="alert" className="text-kb-danger">
                {tooLong ? '对话标题最多 80 个字符。' : '未能保存对话标题，请重试。'}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button type="submit" aria-label={saving ? '正在保存…' : '保存'} loading={saving} disabled={!canSave}>
              {saving ? '正在保存…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
