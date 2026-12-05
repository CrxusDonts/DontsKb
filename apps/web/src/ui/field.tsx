import { cn as twMerge } from '@dontskb/ui/kit/cn';
import { type ReactNode, useId } from 'react';

export type FieldControlProps = { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined };
export function Field({
  label,
  description,
  error,
  children,
  className,
  layout = 'stack',
}: {
  label: string;
  description?: string;
  error?: string | undefined;
  children: (props: FieldControlProps) => ReactNode;
  className?: string;
  layout?: 'stack' | 'row';
}) {
  const id = useId();
  const descriptions = [description ? `${id}-description` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <div
      className={twMerge(
        'grid min-w-0 gap-2',
        layout === 'row' &&
          'border-b border-kb-hairline py-5 last:border-b-0 sm:grid-cols-[minmax(8rem,0.65fr)_minmax(0,1fr)] sm:gap-x-6',
        className,
      )}
    >
      <label
        htmlFor={id}
        className={twMerge('text-[13px] font-medium leading-6 text-kb-ink', layout === 'row' && 'sm:pt-2')}
      >
        {label}
      </label>
      <div className="min-w-0">
        {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': descriptions || undefined })}
        {description && (
          <p id={`${id}-description`} className="mt-2 mb-0 text-xs leading-5 text-kb-ink-2">
            {description}
          </p>
        )}
        {error && (
          <p id={`${id}-error`} className="mt-2 mb-0 text-xs leading-5 text-kb-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
