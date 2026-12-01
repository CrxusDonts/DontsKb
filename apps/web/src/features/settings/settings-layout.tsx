import { cn } from '@dontskb/ui/kit/cn';
import { type ReactNode, useId } from 'react';

export function SettingsSectionHeader({
  title,
  description,
  badge,
  actions,
}: {
  title: string;
  description: string;
  badge?: ReactNode | undefined;
  actions?: ReactNode | undefined;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-kb-line/70 pb-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="m-0 font-kb-serif text-[26px] font-semibold tracking-[-0.02em] leading-[1.25] text-balance text-kb-fg">
            {title}
          </h1>
          {badge}
        </div>
        <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-pretty text-kb-fg-muted">{description}</p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SettingsGroup({
  title,
  description,
  icon,
  badge,
  actions,
  footer,
  className,
  children,
}: {
  title?: string | undefined;
  description?: string | undefined;
  icon?: ReactNode | undefined;
  badge?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  className?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  const descId = useId();
  return (
    <div
      className={cn('mb-5 min-w-0', className)}
      role={title ? 'group' : undefined}
      aria-labelledby={title ? id : undefined}
      aria-describedby={description ? descId : undefined}
    >
      {(title || description || actions || badge) && (
        <div className="mb-2.5 flex min-h-7 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0 flex-1">
            {(title || icon || badge) && (
              <div className="flex flex-wrap items-center gap-2">
                {icon && (
                  <span
                    className="inline-flex shrink-0 items-center justify-center text-kb-fg-muted"
                    aria-hidden="true"
                  >
                    {icon}
                  </span>
                )}
                {title && (
                  <h2 id={id} className="m-0 text-[13px] font-semibold leading-5 text-balance text-kb-fg">
                    {title}
                  </h2>
                )}
                {badge}
              </div>
            )}
            {description && (
              <p id={descId} className="mt-1 mb-0 text-[12px] leading-relaxed text-pretty text-kb-fg-muted">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className="overflow-hidden rounded-[16px] border-0 bg-kb-surface shadow-kb-card">
        {children}
        {footer && (
          <div className="border-0 border-t border-solid border-kb-line/70 bg-kb-subtle/40 px-4.5 py-2.5 text-[12px] leading-relaxed text-kb-fg-muted">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsRow({
  label,
  description,
  control,
  children,
  htmlFor,
}: {
  label: string;
  description?: string;
  control?: ReactNode;
  children?: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="border-0 border-b border-solid border-kb-line/75 px-4.5 py-3.5 last:border-b-0">
      <div className={cn('flex flex-wrap justify-between gap-3', description ? 'items-start' : 'items-center')}>
        <div className="min-w-[min(220px,100%)] flex-1">
          {htmlFor ? (
            <label
              htmlFor={htmlFor}
              className="block break-words text-[13px] font-medium text-kb-fg [overflow-wrap:anywhere]"
            >
              {label}
            </label>
          ) : (
            <div className="break-words text-[13px] font-medium text-kb-fg [overflow-wrap:anywhere]">{label}</div>
          )}
          {description && (
            <p className="mt-1 mb-0 break-words text-[12px] leading-relaxed text-pretty text-kb-fg-muted [overflow-wrap:anywhere]">
              {description}
            </p>
          )}
        </div>
        {control && <div className="max-w-full shrink-0">{control}</div>}
      </div>
      {children && <div className="mt-3 min-w-0 has-[>[hidden]:only-child]:hidden">{children}</div>}
    </div>
  );
}
