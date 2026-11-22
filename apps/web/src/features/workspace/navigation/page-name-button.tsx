import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { FileText } from 'lucide-react';
import { useRef } from 'react';

export function PageNameButton({
  title,
  showIcon = true,
  path,
  current,
  onOpen,
  onPrefetch,
}: {
  title: string;
  showIcon?: boolean;
  path?: string | undefined;
  depth: number;
  current: boolean;
  onOpen: () => void;
  onPrefetch?: (() => void) | undefined;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const shouldOpen = () => {
    const label = labelRef.current;
    if (!label) return false;
    const scroll = label.closest('.page-tree-scroll');
    const actions = label.closest('.sortable-page-row')?.querySelector('.page-row-actions');
    const bounds = label.getBoundingClientRect();
    return (
      scroll !== null &&
      (bounds.left < scroll.getBoundingClientRect().left ||
        bounds.right > (actions?.getBoundingClientRect().left ?? scroll.getBoundingClientRect().right))
    );
  };

  return (
    <TooltipProvider>
      <Tooltip
        delay={350}
        shouldOpen={shouldOpen}
        className="page-name-tooltip z-100 max-w-[min(22rem,calc(100vw-16px))] max-h-[calc(100dvh-16px)] overflow-auto wrap-anywhere [&_strong]:block [&_strong]:font-semibold [&_span]:mt-1 [&_span]:block [&_span]:text-[13px] [&_span]:text-kb-fg-muted"
        content={
          <>
            <strong>{title}</strong>
            {path ? <span>{path}</span> : null}
          </>
        }
      >
        <button
          ref={buttonRef}
          type="button"
          className="page-link flex min-w-max min-h-8! flex-1 cursor-pointer items-center gap-2! rounded-kb-menu-item border-0 bg-transparent px-1 text-left text-[13px]! text-inherit! aria-[current=page]:font-medium! pointer-coarse:min-h-11! [&_svg]:size-[15px]! [&_svg]:shrink-0 [&_svg]:text-kb-fg-muted! aria-[current=page]:[&_svg]:text-kb-primary! [&_span]:whitespace-nowrap"
          aria-current={current ? 'page' : undefined}
          onMouseEnter={onPrefetch}
          onPointerDown={onPrefetch}
          onFocus={onPrefetch}
          onClick={onOpen}
        >
          {showIcon && <FileText aria-hidden="true" size={16} />}
          <span ref={labelRef}>{title}</span>
        </button>
      </Tooltip>
    </TooltipProvider>
  );
}
