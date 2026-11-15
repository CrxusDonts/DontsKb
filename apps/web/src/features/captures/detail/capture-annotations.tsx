import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { usePrefersReducedMotion } from '@dontskb/ui/kit/motion';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { LoaderCircle, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { Capture } from '../capture-api';

export type AnnotationField = 'title' | 'note';

export function CaptureAnnotations({
  capture,
  compact,
  field,
  title,
  note,
  busy,
  dirty,
  onEdit,
  onChange,
  onSave,
  onCancel,
}: {
  capture: Capture;
  compact: boolean;
  field: AnnotationField | null;
  title: string;
  note: string;
  busy: boolean;
  dirty: boolean;
  onEdit: (field: AnnotationField) => void;
  onChange: (field: AnnotationField, value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const titleInput = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const editing = field !== null;
  useEffect(() => {
    if (compact && field) (field === 'title' ? titleInput.current : noteInput.current)?.focus();
  }, [compact, field]);
  return (
    <section aria-label="卡片备注" className="border-t border-kb-line pt-4">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        <h2 className="m-0 text-xs font-medium text-kb-fg-muted">{editing ? '编辑卡片' : '备注'}</h2>
        {compact && !editing && capture.note && !capture.trashedAt && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onEdit('note')}>
            编辑备注
          </Button>
        )}
      </div>
      {!editing &&
        (capture.note ? (
          <p className="m-0 whitespace-pre-wrap text-sm leading-7">{capture.note}</p>
        ) : !capture.trashedAt ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 justify-start px-2 font-normal text-kb-fg-muted"
            disabled={busy}
            onClick={() => onEdit('note')}
          >
            <Plus aria-hidden />
            添加备注
          </Button>
        ) : (
          <p className="m-0 text-xs text-kb-fg-muted">暂无备注</p>
        ))}
      <motion.div
        initial={false}
        animate={{ height: editing ? 'auto' : 0, opacity: editing ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        aria-hidden={!editing}
        inert={!editing}
        className="overflow-hidden"
      >
        <fieldset
          disabled={busy || !!capture.trashedAt || !editing}
          className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
        >
          <label className="flex flex-col gap-1.5 text-xs text-kb-fg-muted">
            我的标题
            <Input ref={titleInput} value={title} onChange={event => onChange('title', event.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs text-kb-fg-muted">
            我的备注
            <Textarea
              ref={noteInput}
              rows={4}
              className="resize-y text-sm leading-6"
              value={note}
              onChange={event => onChange('note', event.target.value)}
            />
          </label>
        </fieldset>
        {!compact && !capture.trashedAt && dirty && (
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              busy={busy}
              disabled={[...title].length > 300 || [...note].length > 10000}
              onClick={onSave}
            >
              {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}保存修改
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
              取消修改
            </Button>
          </div>
        )}
      </motion.div>
    </section>
  );
}
