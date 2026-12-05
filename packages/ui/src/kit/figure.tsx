import type { ComponentProps } from 'react';
import { cn } from './cn';

export type FigureSize = 'hero' | 'panel' | 'tile';

export type FigurePart = {
  value: string | number;
  unit?: string | undefined;
  unitPosition?: 'suffix' | 'prefix' | undefined;
};

export type FigureProps = Omit<ComponentProps<'div'>, 'children'> & {
  size?: FigureSize;
  value?: string | number | undefined;
  unit?: string | undefined;
  unitPosition?: 'suffix' | 'prefix' | undefined;
  parts?: ReadonlyArray<FigurePart> | undefined;
};

const digitSizes: Record<FigureSize, string> = {
  hero: 'text-[72px] sm:text-[84px] md:text-[96px]',
  panel: 'text-[48px] sm:text-[64px]',
  tile: 'text-[32px] sm:text-[36px]',
};

const unitSizes: Record<FigureSize, string> = {
  hero: 'text-[30px] sm:text-[34px] md:text-[38px]',
  panel: 'text-[20px] sm:text-[26px]',
  tile: 'text-[15px] sm:text-[17px]',
};

/** Native 主数字：500 中等字重比例数字 + 同基线 ~40% 灰阶单位，行高 1.05。 */
export function Figure({
  size = 'hero',
  value,
  unit,
  unitPosition = 'suffix',
  parts,
  className,
  ...props
}: FigureProps) {
  const items: ReadonlyArray<FigurePart> =
    parts && parts.length > 0 ? parts : value !== undefined ? [{ value, unit, unitPosition }] : [];

  return (
    <div
      data-slot="figure"
      data-size={size}
      className={cn('kb-figure inline-flex flex-wrap items-baseline gap-x-[0.13em]', digitSizes[size], className)}
      {...props}
    >
      {items.map((part, index) => {
        const position = part.unitPosition ?? unitPosition;
        const unitEl = part.unit ? (
          <span className={cn('font-medium tracking-normal text-kb-ink-2', unitSizes[size])}>{part.unit}</span>
        ) : null;
        return (
          <span key={`${index}:${String(part.value)}`} className="inline-flex items-baseline gap-[3px]">
            {position === 'prefix' ? unitEl : null}
            <span>{part.value}</span>
            {position === 'suffix' ? unitEl : null}
          </span>
        );
      })}
    </div>
  );
}
