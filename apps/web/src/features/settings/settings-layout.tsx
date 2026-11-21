import { cn } from '@dontskb/ui/kit/cn';
import { type ReactNode, useId } from 'react';

export function SettingsSectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="mb-4">
      <h1 className="m-0 text-[18px] font-semibold leading-7">{title}</h1>
      <p className="mt-1 mb-0 text-[12.5px] leading-relaxed text-kb-fg-muted">{description}</p>
    </header>
  );
}

export function SettingsGroup({
  title,
  description,
  actions,
  footer,
  children,
}: {
  title?: string | undefined;
  description?: string | undefined;
  actions?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  children: ReactNode;
}) {
  const id = useId();
  const descId = useId();
  return (
    <div
      className="mb-4 min-w-0"
      role={title ? 'group' : undefined}
      aria-labelledby={title ? id : undefined}
      aria-describedby={description ? descId : undefined}
    >
      {(title || description || actions) && (
        <div className="mb-2 flex min-h-7 flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 id={id} className="m-0 text-[12px] font-medium text-kb-fg-muted">
                {title}
              </h2>
            )}
            {description && (
              <p id={descId} className="mt-1 mb-0 text-[12px] leading-relaxed text-kb-fg-muted">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className="overflow-hidden rounded-[14px] border border-solid border-kb-line bg-kb-surface">
        {children}
        {footer && (
          <div className="border-0 border-t border-solid border-kb-line px-4 py-3 text-[12px] leading-relaxed text-kb-fg-muted">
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
    <div className="border-0 border-b border-solid border-kb-line px-4 py-3.5 last:border-b-0">
      <div className={cn('flex flex-wrap justify-between gap-3', description ? 'items-start' : 'items-center')}>
        <div className="min-w-[min(200px,100%)] flex-1">
          {htmlFor ? (
            <label htmlFor={htmlFor} className="block break-words text-[13px] [overflow-wrap:anywhere]">
              {label}
            </label>
          ) : (
            <div className="break-words text-[13px] [overflow-wrap:anywhere]">{label}</div>
          )}
          {description && (
            <p className="mt-0.5 mb-0 break-words text-[11.5px] leading-relaxed text-kb-fg-faint [overflow-wrap:anywhere]">
              {description}
            </p>
          )}
        </div>
        {control && <div className="max-w-full shrink-0">{control}</div>}
      </div>
      {children && <div className="mt-3 min-w-0">{children}</div>}
    </div>
  );
}
