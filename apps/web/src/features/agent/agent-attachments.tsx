import { PaperclipIcon, PlusIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { PopoverSurface } from '../../ui/popover';

export function AgentAttachments({
  canAttachArticle,
  disabled,
  onArticle,
  onFile,
  onPages,
}: {
  canAttachArticle: boolean;
  disabled: boolean;
  onArticle: () => void;
  onFile: (file: File) => void;
  onPages?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div
      ref={root}
      className="relative shrink-0"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <Button
        ref={trigger}
        variant="ghost"
        size="icon"
        className="size-[40px] p-[8px] pointer-coarse:size-[44px]"
        aria-label="附加上下文"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
      >
        <PlusIcon size={19} />
      </Button>
      {open ? (
        <PopoverSurface
          className="absolute bottom-full left-0 z-10 mb-2 grid w-52 gap-1 rounded-xl border border-subtle bg-raised p-1.5 shadow-lg"
          role="group"
          aria-label="附加内容"
        >
          {onPages ? (
            <Button
              variant="ghost"
              className="justify-start text-xs"
              disabled={disabled}
              onClick={() => {
                onPages();
                close();
              }}
            >
              选择参考页面
            </Button>
          ) : null}
          {canAttachArticle ? (
            <Button
              variant="ghost"
              className="justify-start text-xs"
              disabled={disabled}
              onClick={() => {
                onArticle();
                close();
              }}
            >
              ＋ 附加当前文章
            </Button>
          ) : null}
          <Button
            variant="ghost"
            className="justify-start text-xs"
            disabled={disabled}
            onClick={() => {
              picker.current?.click();
              close();
            }}
          >
            <PaperclipIcon size={16} />
            上传文件
          </Button>
        </PopoverSurface>
      ) : null}
      <input
        ref={picker}
        className="sr-only"
        tabIndex={-1}
        type="file"
        aria-label="附加文件"
        disabled={disabled}
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = '';
        }}
      />
    </div>
  );
}
