import { Brain, ChevronDown, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Collapsible } from 'radix-ui';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cn } from './cn';
import { usePrefersReducedMotion } from './motion';

interface ChainOfThoughtContextValue {
  open: boolean;
}

const ChainOfThoughtContext = createContext<ChainOfThoughtContextValue>({ open: false });

const COLLAPSE_EASE = [0.2, 0.8, 0.2, 1] as const;

function AnimatedCollapsibleContent({
  open,
  keepMounted = false,
  slot,
  className,
  children,
}: {
  open: boolean;
  keepMounted?: boolean;
  slot: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const wasInitiallyOpen = useRef(open);
  const [hasOpened, setHasOpened] = useState(open);

  if (open && !hasOpened) {
    setHasOpened(true);
  }

  if (keepMounted) {
    if (!hasOpened && !open) return null;
    if (reduced) {
      return (
        <Collapsible.Content
          forceMount
          data-slot={slot}
          aria-hidden={!open || undefined}
          inert={!open ? true : undefined}
          className={cn(!open && 'hidden', className)}
        >
          {children}
        </Collapsible.Content>
      );
    }
    return (
      <Collapsible.Content forceMount asChild>
        <motion.div
          data-slot={slot}
          initial={wasInitiallyOpen.current ? false : { height: 0, opacity: 0.01 }}
          animate={
            open
              ? { display: 'block', height: 'auto', opacity: 1 }
              : { height: 0, opacity: 0, transitionEnd: { display: 'none' } }
          }
          transition={{ duration: 0.2, ease: COLLAPSE_EASE }}
          aria-hidden={!open || undefined}
          inert={!open ? true : undefined}
          className={cn('overflow-hidden', !open && 'pointer-events-none', className)}
        >
          {children}
        </motion.div>
      </Collapsible.Content>
    );
  }

  if (reduced) {
    if (!open) return null;
    return (
      <Collapsible.Content forceMount data-slot={slot} className={className}>
        {children}
      </Collapsible.Content>
    );
  }

  return (
    <AnimatePresence initial={false}>
      {open ? (
        <Collapsible.Content forceMount asChild>
          <motion.div
            key={slot}
            data-slot={slot}
            initial={{ height: 0, opacity: 0.01 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: COLLAPSE_EASE }}
            className={cn('overflow-hidden', className)}
          >
            {children}
          </motion.div>
        </Collapsible.Content>
      ) : null}
    </AnimatePresence>
  );
}

export interface ChainOfThoughtProps
  extends Omit<ComponentProps<typeof Collapsible.Root>, 'open' | 'defaultOpen' | 'onOpenChange'> {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
}

export function ChainOfThought({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
  ...props
}: ChainOfThoughtProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : uncontrolledOpen;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  return (
    <ChainOfThoughtContext.Provider value={{ open }}>
      <Collapsible.Root
        data-slot="chain-of-thought"
        open={open}
        onOpenChange={handleOpenChange}
        className={cn('group/cot min-w-0 font-kb-ui text-[13px] text-kb-fg-muted', className)}
        {...props}
      >
        {children}
      </Collapsible.Root>
    </ChainOfThoughtContext.Provider>
  );
}

export interface ChainOfThoughtTriggerProps extends Omit<ComponentProps<typeof Collapsible.Trigger>, 'children'> {
  /** 运行态时启用柔和文字流光 */
  active?: boolean | undefined;
  /** 是否在标题上附带 role="status" */
  statusRole?: boolean | undefined;
  /** 标题前置微图标 */
  icon?: ReactNode | undefined;
  /** 可选步骤计数胶囊 */
  stepCount?: number | undefined;
  /** 右侧轻量附加操作（独立于折叠按钮外，避免嵌套 button） */
  actions?: ReactNode | undefined;
  /** 外层标题行容器类名 */
  containerClassName?: string | undefined;
  children: ReactNode;
}

export function ChainOfThoughtTrigger({
  active = false,
  statusRole = false,
  icon,
  stepCount,
  actions,
  containerClassName,
  className,
  children,
  ...props
}: ChainOfThoughtTriggerProps) {
  const { open } = useContext(ChainOfThoughtContext);
  return (
    <div
      data-slot="chain-of-thought-header"
      className={cn('flex min-h-7 min-w-0 items-center justify-between gap-2', containerClassName)}
    >
      <Collapsible.Trigger
        data-slot="chain-of-thought-trigger"
        data-cot-trigger=""
        className={cn(
          'group/cot-trigger inline-flex min-h-7 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-kb-menu-item border-0 bg-transparent px-1 py-0.5 text-left text-[13px] font-medium text-kb-fg-muted transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11',
          className,
        )}
        {...props}
      >
        {icon ? (
          <span
            className={cn(
              'inline-flex shrink-0 items-center [&_svg]:size-3.5!',
              active ? 'text-kb-accent' : 'text-kb-fg-faint',
            )}
          >
            {icon}
          </span>
        ) : active ? (
          <span
            aria-hidden
            className="inline-block size-1.5 shrink-0 rounded-full bg-kb-accent motion-safe:animate-pulse"
          />
        ) : null}
        <span
          role={statusRole ? 'status' : undefined}
          className={cn('min-w-0 truncate tabular-nums', active && 'kb-text-shimmer')}
        >
          {children}
        </span>
        {stepCount !== undefined ? (
          <span
            data-slot="chain-of-thought-count"
            className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-kb-subtle px-1.5 text-[11px] font-medium tabular-nums text-kb-fg-muted"
          >
            {stepCount}
          </span>
        ) : null}
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3.5! shrink-0 text-kb-fg-faint transition-transform duration-200 ease-(--kb-ease-out) motion-reduce:transition-none group-hover/cot-trigger:text-kb-fg-muted',
            open && 'rotate-180',
          )}
        />
      </Collapsible.Trigger>
      {actions ? (
        <div
          data-slot="chain-of-thought-actions"
          className="flex shrink-0 items-center gap-1 opacity-55 transition-opacity duration-(--kb-dur-fast) group-hover/cot:opacity-100 group-focus-within/cot:opacity-100 hover:opacity-100 pointer-coarse:opacity-100 [&_svg]:size-3.5!"
        >
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export interface ChainOfThoughtContentProps {
  /** 收起后是否保留子组件挂载状态（用于保持内部展开态与请求失效语义） */
  keepMounted?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
}

export function ChainOfThoughtContent({ keepMounted = false, className, children }: ChainOfThoughtContentProps) {
  const { open } = useContext(ChainOfThoughtContext);
  return (
    <AnimatedCollapsibleContent
      open={open}
      keepMounted={keepMounted}
      slot="chain-of-thought-content"
      className={cn('max-w-[70ch]', className)}
    >
      <div className="pt-1.5 pb-0.5">{children}</div>
    </AnimatedCollapsibleContent>
  );
}

export function ChainOfThoughtSteps({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="chain-of-thought-steps"
      className={cn('ml-1.5 flex min-w-0 flex-col gap-0.5 border-l border-kb-line pl-3', className)}
      {...props}
    />
  );
}

export type ChainOfThoughtStepStatus = 'complete' | 'active' | 'error' | 'pending';

const stepNodeTone: Record<ChainOfThoughtStepStatus, string> = {
  complete: 'text-kb-fg-muted',
  active: 'text-kb-accent',
  error: 'text-kb-warning',
  pending: 'text-kb-fg-faint',
};

export interface ChainOfThoughtStepProps {
  /** 语义微图标；variant="note" 时渲染柔和圆点 */
  icon?: ReactNode | undefined;
  /** 步骤状态：complete | active | error | pending */
  status?: ChainOfThoughtStepStatus | undefined;
  /** 节点样式：step（语义微图标节点）或 note（旁白微圆点节点） */
  variant?: 'step' | 'note' | undefined;
  /** 主文案（或旁白内容） */
  label: ReactNode;
  /** 主文案同行右侧的轻量补充（如命令、搜索词、域名） */
  description?: ReactNode | undefined;
  /** 独立交互微胶囊（如可点击文件名胶囊，渲染于折叠按钮之外避免嵌套 button） */
  pill?: ReactNode | undefined;
  /** 主行下方的一行提示（如失败简述） */
  caption?: ReactNode | undefined;
  /** 右端元信息（如耗时 0.8s 或状态文字） */
  meta?: ReactNode | undefined;
  /** 是否强制隐藏底部连线；保留接口兼容 */
  isLast?: boolean | undefined;
  /** 受控展开态 */
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** 可展开的单步详情内容 */
  children?: ReactNode | undefined;
  className?: string | undefined;
}

export function ChainOfThoughtStep({
  icon,
  status = 'complete',
  variant = 'step',
  label,
  description,
  pill,
  caption,
  meta,
  isLast: _isLast,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
  className,
}: ChainOfThoughtStepProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : uncontrolledOpen;
  const expandable = children !== undefined && children !== null;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  if (variant === 'note') {
    return (
      <div
        data-slot="chain-of-thought-step"
        data-variant="note"
        data-status={status}
        className={cn('group/cot-step flex min-w-0 items-start gap-2 py-0.5', className)}
      >
        <span aria-hidden className="mt-[7px] ml-1 size-1.5 shrink-0 rounded-full bg-kb-fg-faint/65" />
        <div className="min-w-0 flex-1 text-[13px] leading-5 text-kb-fg-muted">{label}</div>
      </div>
    );
  }

  const nodeIcon = (
    <span
      aria-hidden
      data-slot="chain-of-thought-step-icon"
      data-status={status}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center transition-colors [&_svg]:size-[13px]!',
        stepNodeTone[status],
      )}
    >
      {icon}
    </span>
  );

  if (!expandable) {
    return (
      <div
        data-slot="chain-of-thought-step"
        data-variant="step"
        data-status={status}
        className={cn('group/cot-step min-w-0 py-0.5', className)}
      >
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          {nodeIcon}
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-[13px] text-kb-fg">{label}</span>
            {pill}
            {description ? <span className="min-w-0 truncate text-xs text-kb-fg-muted">{description}</span> : null}
          </span>
          {meta ? <span className="shrink-0">{meta}</span> : null}
        </div>
        {caption ? <div className="pl-6 pt-0.5 text-xs leading-5">{caption}</div> : null}
      </div>
    );
  }

  const chevron = (
    <ChevronRight
      aria-hidden
      className={cn(
        'size-3.5! shrink-0 text-kb-fg-faint transition-transform duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
        open && 'rotate-90',
      )}
    />
  );

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={handleOpenChange}
      data-slot="chain-of-thought-step"
      data-variant="step"
      data-status={status}
      className={cn('group/cot-step min-w-0 py-0.5', className)}
    >
      {pill ? (
        <div
          data-slot="chain-of-thought-step-header"
          className="relative flex min-h-6 min-w-0 items-center gap-2 rounded-kb-menu-item px-1 py-0.5 transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover"
        >
          {nodeIcon}
          <Collapsible.Trigger
            data-slot="chain-of-thought-step-trigger"
            data-cot-trigger=""
            className="flex min-h-6 shrink-0 cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent p-0 text-left text-[13px] text-kb-fg after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11"
          >
            <span className="shrink-0 text-kb-fg">{label}</span>
          </Collapsible.Trigger>
          <span className="relative z-10 flex min-w-0 max-w-full items-center">{pill}</span>
          {description ? (
            <span className="min-w-0 flex-1 truncate text-xs text-kb-fg-muted">{description}</span>
          ) : (
            <span className="flex-1" />
          )}
          {meta ? <span className="shrink-0">{meta}</span> : null}
          {chevron}
        </div>
      ) : (
        <Collapsible.Trigger
          data-slot="chain-of-thought-step-trigger"
          data-cot-trigger=""
          className="flex min-h-6 w-full min-w-0 cursor-pointer items-center gap-2 rounded-kb-menu-item border-0 bg-transparent px-1 py-0.5 text-left text-[13px] transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11"
        >
          {nodeIcon}
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-kb-fg">{label}</span>
            {description ? <span className="min-w-0 truncate text-xs text-kb-fg-muted">{description}</span> : null}
          </span>
          {meta ? <span className="shrink-0">{meta}</span> : null}
          {chevron}
        </Collapsible.Trigger>
      )}
      {caption ? <div className="pl-7 pt-0.5 text-xs leading-5">{caption}</div> : null}
      <AnimatedCollapsibleContent open={open} slot="chain-of-thought-step-content" className="min-w-0">
        <div className="pt-1 pb-0.5 pl-6">{children}</div>
      </AnimatedCollapsibleContent>
    </Collapsible.Root>
  );
}

export interface ReasoningBlockProps {
  /** 思考正文内容 */
  children: ReactNode;
  /** 是否正在流式思考中：流式时启用 Shimmer 与自动预览，结束后静默收起 */
  isStreaming?: boolean | undefined;
  /** 初始即展示完整流式推理（例如从外层渐隐预览点击展开时） */
  defaultExpandedFull?: boolean | undefined;
  /** 折叠块标题（默认流式时「正在思考…」，结束后「思考过程」） */
  title?: ReactNode | undefined;
  /** 受控展开态 */
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  className?: string | undefined;
}

export function ReasoningBlock({
  children,
  isStreaming = false,
  defaultExpandedFull = false,
  title,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
}: ReasoningBlockProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen || isStreaming);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : uncontrolledOpen;
  const userToggledRef = useRef(false);
  const prevStreamingRef = useRef(isStreaming);

  useEffect(() => {
    if (isControlled) return;
    if (isStreaming && !prevStreamingRef.current) {
      userToggledRef.current = false;
      setUncontrolledOpen(true);
    } else if (!isStreaming && prevStreamingRef.current && !userToggledRef.current) {
      setUncontrolledOpen(false);
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming, isControlled]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      userToggledRef.current = true;
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const [fullExpanded, setFullExpanded] = useState(defaultExpandedFull);

  useEffect(() => {
    if (defaultExpandedFull) setFullExpanded(true);
  }, [defaultExpandedFull]);

  useEffect(() => {
    if (!isStreaming) setFullExpanded(false);
  }, [isStreaming]);

  const heading = title ?? (isStreaming ? '正在思考…' : '思考过程');
  const fadedPreview = isStreaming && !fullExpanded;

  return (
    <Collapsible.Root
      data-slot="reasoning-block"
      data-streaming={isStreaming ? 'true' : undefined}
      open={open}
      onOpenChange={handleOpenChange}
      className={cn('min-w-0 border-l border-kb-line pl-3 text-kb-fg-muted', className)}
    >
      <Collapsible.Trigger
        data-slot="reasoning-trigger"
        data-cot-trigger=""
        className="flex min-h-6 w-full cursor-pointer items-center gap-1.5 rounded-sm border-0 bg-transparent p-0 text-left text-xs font-medium text-kb-fg-muted transition-colors duration-(--kb-dur-fast) hover:text-kb-fg focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11"
      >
        <Brain
          aria-hidden
          className={cn('size-[13px]! shrink-0', isStreaming ? 'text-kb-accent' : 'text-kb-fg-faint')}
        />
        <span className={cn('min-w-0 truncate', isStreaming && 'kb-text-shimmer')}>{heading}</span>
        <ChevronRight
          aria-hidden
          className={cn(
            'ml-auto size-3.5! shrink-0 text-kb-fg-faint transition-transform duration-200 ease-(--kb-ease-out) motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
      </Collapsible.Trigger>
      <AnimatedCollapsibleContent open={open} slot="reasoning-content">
        {fadedPreview ? (
          <button
            type="button"
            data-slot="reasoning-faded-preview"
            onClick={() => setFullExpanded(true)}
            className="mt-1 block max-h-[4.75em] w-full cursor-pointer overflow-hidden border-0 bg-transparent p-0 text-left text-xs leading-relaxed text-kb-fg-muted/90 whitespace-pre-wrap break-words [mask-image:linear-gradient(to_bottom,black_48%,transparent_100%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            {children}
          </button>
        ) : (
          <div
            className={cn(
              'mt-1.5 pt-0.5 text-xs leading-relaxed text-kb-fg-muted whitespace-pre-wrap break-words overflow-y-auto',
              isStreaming ? 'max-h-48' : 'max-h-64',
            )}
          >
            {children}
          </div>
        )}
      </AnimatedCollapsibleContent>
    </Collapsible.Root>
  );
}
