import type { ComponentProps } from 'react';
import { cn } from './cn';

export type AtmosphereVariant = 'quiet' | 'scenic' | 'warm-scenic';

export type AtmosphereBackdropProps = ComponentProps<'div'> & {
  variant?: AtmosphereVariant;
  fixed?: boolean;
};

/** Native 大气背景层：暖白/深黑曜石画布 + 顶部冷雾 + 右上局部暖辉，绝不遮挡交互。 */
export function AtmosphereBackdrop({ variant = 'quiet', fixed = true, className, ...props }: AtmosphereBackdropProps) {
  return (
    <div
      aria-hidden="true"
      data-slot="atmosphere-backdrop"
      data-variant={variant}
      className={cn(
        'kb-atmosphere pointer-events-none overflow-hidden',
        fixed ? 'fixed inset-0 -z-10' : 'absolute inset-0 -z-10',
        className,
      )}
      {...props}
    >
      {variant !== 'quiet' ? <span aria-hidden="true" className="kb-atmosphere-disc" /> : null}
    </div>
  );
}
