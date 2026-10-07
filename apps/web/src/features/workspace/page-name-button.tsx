import { FileTextIcon } from '@phosphor-icons/react';
import { useRef } from 'react';
import { Tooltip } from '../../ui/tooltip';

export function PageNameButton({
  title,
  path,
  current,
  onOpen,
}: {
  title: string;
  path?: string | undefined;
  depth: number;
  current: boolean;
  onOpen: () => void;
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
    <Tooltip
      delay={350}
      shouldOpen={shouldOpen}
      externalAnchorRef={buttonRef}
      className="page-name-tooltip"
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
        className="page-link flex min-w-max min-h-9 flex-1 items-center gap-2 rounded-md border-0 bg-transparent px-1 text-left text-[0.8125rem] text-foreground cursor-pointer aria-[current=page]:font-medium [@media(pointer:coarse)]:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle aria-[current=page]:[&_svg]:text-accent [&_span]:whitespace-nowrap"
        aria-current={current ? 'page' : undefined}
        onClick={onOpen}
      >
        <FileTextIcon aria-hidden="true" size={16} />
        <span ref={labelRef}>{title}</span>
      </button>
    </Tooltip>
  );
}
