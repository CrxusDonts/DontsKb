import { useId, type ReactNode } from 'react';

export function SettingsSectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="mb-4">
      <h1 className="m-0 text-[18px] font-semibold leading-7">{title}</h1>
      <p className="mt-1 mb-0 text-[12.5px] leading-relaxed text-kb-fg-muted">{description}</p>
    </header>
  );
}

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="mb-3.5 min-w-0" role={title ? 'group' : undefined} aria-labelledby={title ? id : undefined}>
      {title && (
        <h2 id={id} className="mt-0 mb-2 text-[12px] font-normal text-kb-fg-muted">
          {title}
        </h2>
      )}
      <div className="overflow-hidden rounded-[14px] border border-solid border-kb-line">{children}</div>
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
    <div className="border-0 border-b border-solid border-kb-line px-3.5 py-2.75 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[200px] flex-1">
          {htmlFor ? (
            <label htmlFor={htmlFor} className="text-[13px]">
              {label}
            </label>
          ) : (
            <div className="text-[13px]">{label}</div>
          )}
          {description && <p className="mt-0.5 mb-0 text-[11.5px] leading-relaxed text-kb-fg-faint">{description}</p>}
        </div>
        {control && <div className="max-w-full shrink-0">{control}</div>}
      </div>
      {children && <div className="mt-3 min-w-0">{children}</div>}
    </div>
  );
}
