'use client';
// beui.dev/components/motion/animated-toast-stack

import {
  WarningCircleIcon as AlertCircle,
  BellIcon as Bell,
  CheckIcon as Check,
  InfoIcon as Info,
  SpinnerGapIcon as LoaderCircle,
  type Icon as LucideIcon,
  XIcon as X,
} from '@phosphor-icons/react';
import { AnimatePresence, motion, type Transition, useReducedMotion } from 'motion/react';
import { memo, type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { EASE_OUT } from './ease';
import { cn } from './utils';

export type ToastStatus = 'neutral' | 'info' | 'loading' | 'success' | 'error';
export type ToastPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export type AnimatedToastAction = {
  label: ReactNode;
  onClick: (toast: AnimatedToast) => void;
};

export type AnimatedToast = {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  status?: ToastStatus;
  icon?: ReactNode;
  action?: AnimatedToastAction;
  duration?: number;
  dismissible?: boolean;
  createdAt?: number;
};

export type ToastInput = Omit<AnimatedToast, 'id' | 'createdAt'> & {
  id?: string;
};

export type ToastClassNames = {
  root?: string;
  item?: string;
  surface?: string;
  iconWrap?: string;
  content?: string;
  title?: string;
  description?: string;
  action?: string;
  close?: string;
  progress?: string;
};

export interface AnimatedToastStackProps {
  toasts: AnimatedToast[];
  onDismiss?: ((id: string) => void) | undefined;
  position?: ToastPosition;
  placement?: 'static' | 'fixed' | 'absolute';
  fixed?: boolean;
  portal?: boolean;
  portalRoot?: Element | null;
  maxVisible?: number;
  className?: string;
  classNames?: ToastClassNames | undefined;
  icons?: Partial<Record<ToastStatus, ReactNode>> | undefined;
  renderToast?: ((toast: AnimatedToast) => ReactNode) | undefined;
}

const STACK_SPRING: Transition = { duration: 0.18, ease: EASE_OUT };

const CONTENT_TRANSITION = {
  duration: 0.18,
  ease: EASE_OUT,
} as const;

const STATUS_ICON: Record<ToastStatus, LucideIcon> = {
  neutral: Bell,
  info: Info,
  loading: LoaderCircle,
  success: Check,
  error: AlertCircle,
};

const STATUS_CLASS: Record<ToastStatus, string> = {
  neutral: 'text-muted bg-hover/60',
  info: 'text-accent bg-hover',
  loading: 'text-accent bg-hover',
  success: 'text-emerald-600 bg-emerald-500/10 dark:text-emerald-400',
  error: 'text-danger bg-destructive/10',
};

const POSITION_CLASS: Record<ToastPosition, string> = {
  'top-left': 'left-4 top-4',
  'top-center': 'left-1/2 top-4 -translate-x-1/2',
  'top-right': 'right-4 top-4',
  'bottom-left': 'bottom-6 left-4',
  'bottom-center': 'bottom-6 left-1/2 -translate-x-1/2',
  'bottom-right': 'bottom-6 right-4',
};

export function AnimatedToastStack({
  toasts,
  onDismiss,
  position = 'bottom-right',
  placement,
  fixed = false,
  portal,
  portalRoot,
  maxVisible = 4,
  className,
  classNames,
  icons,
  renderToast,
}: AnimatedToastStackProps) {
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const visibleToasts = toasts.slice(-maxVisible);
  const isBottom = position.startsWith('bottom');
  const resolvedPlacement = placement ?? (fixed ? 'fixed' : 'static');
  const shouldPortal = portal ?? resolvedPlacement === 'fixed';

  useEffect(() => {
    setPortalTarget(shouldPortal ? (portalRoot ?? document.body) : null);
  }, [portalRoot, shouldPortal]);

  const stack = (
    <ol
      aria-label="通知"
      aria-live="polite"
      aria-atomic="false"
      className={cn(
        'm-0 list-none p-0 pointer-events-none flex w-[calc(100vw-2rem)] max-w-sm gap-2',
        isBottom ? 'flex-col-reverse' : 'flex-col',
        resolvedPlacement === 'fixed' && 'fixed z-[90]',
        resolvedPlacement === 'absolute' && 'absolute z-20',
        resolvedPlacement !== 'static' && POSITION_CLASS[position],
        classNames?.root,
        className,
      )}
    >
      <>
        {visibleToasts.map((toast, index) => (
          <ToastItem
            key={toast.id}
            toast={toast}
            index={index}
            onDismiss={onDismiss}
            classNames={classNames}
            icons={icons}
            renderToast={renderToast}
          />
        ))}
      </>
    </ol>
  );

  if (shouldPortal && !portalTarget) {
    return null;
  }

  if (shouldPortal && portalTarget) {
    return createPortal(stack, portalTarget);
  }

  return stack;
}

const ToastItem = memo(function ToastItem({
  toast,
  index,
  onDismiss,
  classNames,
  icons,
  renderToast,
}: {
  toast: AnimatedToast;
  index: number;
  onDismiss?: ((id: string) => void) | undefined;
  classNames?: ToastClassNames | undefined;
  icons?: Partial<Record<ToastStatus, ReactNode>> | undefined;
  renderToast?: ((toast: AnimatedToast) => ReactNode) | undefined;
}) {
  const reduce = useReducedMotion();
  const status = toast.status ?? 'neutral';
  const Icon = STATUS_ICON[status];
  const iconNode = icons?.[status] ?? toast.icon ?? <Icon className="h-3.5 w-3.5" />;
  const canDismiss = toast.dismissible !== false && Boolean(onDismiss);
  const hasDetails = Boolean(toast.description || toast.action);

  return (
    <motion.li
      layout
      initial={false}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={
        reduce
          ? { opacity: 0 }
          : {
              opacity: 0,
              x: 32,
              scale: 0.96,
              transition: { duration: 0.18, ease: EASE_OUT },
            }
      }
      transition={STACK_SPRING}
      drag={canDismiss && !reduce ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.18}
      onDragEnd={(_, info) => {
        if (!canDismiss || !onDismiss) return;
        if (Math.abs(info.offset.x) > 72 || Math.abs(info.velocity.x) > 520) {
          onDismiss(toast.id);
        }
      }}
      className={cn('pointer-events-auto relative will-change-transform', classNames?.item)}
      style={{ zIndex: 20 - index }}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border border-subtle bg-raised p-3 shadow-[var(--shadow-float)]',
          classNames?.surface,
        )}
      >
        {renderToast ? (
          renderToast(toast)
        ) : (
          <div className={cn('flex gap-3', hasDetails ? 'items-start' : 'items-center')}>
            <motion.span
              layout
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                hasDetails && 'mt-0.5',
                STATUS_CLASS[status],
                classNames?.iconWrap,
              )}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={status}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.8 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.9 }}
                  transition={CONTENT_TRANSITION}
                  className="inline-flex"
                >
                  {status === 'loading' ? <span className="inline-flex animate-spin">{iconNode}</span> : iconNode}
                </motion.span>
              </AnimatePresence>
            </motion.span>

            <div className={cn('min-w-0 flex-1', classNames?.content)}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={`${toast.id}-${status}-${String(toast.title)}`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={CONTENT_TRANSITION}
                >
                  <p className={cn('truncate text-sm font-medium leading-5 text-foreground', classNames?.title)}>
                    {toast.title}
                  </p>
                  {toast.description ? (
                    <p className={cn('mt-0.5 line-clamp-2 text-xs leading-4 text-muted', classNames?.description)}>
                      {toast.description}
                    </p>
                  ) : null}
                </motion.div>
              </AnimatePresence>

              {toast.action ? (
                <button
                  type="button"
                  onClick={() => toast.action?.onClick(toast)}
                  className={cn(
                    'mt-2 inline-flex h-7 items-center rounded-full bg-hover/80 px-3 text-xs font-medium text-foreground transition-colors hover:bg-hover',
                    classNames?.action,
                  )}
                >
                  {toast.action.label}
                </button>
              ) : null}
            </div>

            {canDismiss ? (
              <button
                type="button"
                onClick={() => onDismiss?.(toast.id)}
                aria-label="Dismiss toast"
                className={cn(
                  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover/80 hover:text-foreground',
                  classNames?.close,
                )}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        )}
      </div>
    </motion.li>
  );
});
