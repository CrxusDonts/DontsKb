import { ChevronRight } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps, MouseEventHandler, ReactNode } from 'react';
import { cn } from './cn';
import { Figure, type FigurePart } from './figure';
import { GlassPanel, type GlassPanelProps } from './glass-panel';

export type ListPanelProps = Omit<GlassPanelProps, 'radius'>;

/** Native 列表面板：26px 悬浮玻璃容器，上下留 4px 内距，行高与内缩分隔线由 ListRow 承载。 */
export function ListPanel({ material = 'glass', className, ...props }: ListPanelProps) {
  return (
    <GlassPanel
      data-slot="list-panel"
      material={material}
      radius="panel"
      className={cn('overflow-hidden py-1', className)}
      {...props}
    />
  );
}

export type ListRowState = 'default' | 'current' | 'inactive';

export type ListRowProps = Omit<ComponentProps<'div'>, 'title' | 'onClick'> & {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  state?: ListRowState;
  insetHairline?: boolean;
  asChild?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
};

/** Native 面板行：54/66px 行高、30px 裸图标列、60px 内缩 0.5px 发丝线与至多 1 条当前琥珀态。 */
export function ListRow({
  icon,
  title,
  subtitle,
  trailing,
  chevron = false,
  state = 'default',
  insetHairline = true,
  asChild = false,
  onClick,
  className,
  ...props
}: ListRowProps) {
  const interactive = Boolean(onClick);
  const content = (
    <>
      {icon ? (
        <span
          aria-hidden="true"
          className={cn(
            'flex w-[30px] shrink-0 items-center justify-center [&_svg]:size-[18px] [&_svg]:shrink-0',
            state === 'current' ? 'text-kb-amber' : state === 'inactive' ? 'text-kb-ink-3' : 'text-kb-ink-2',
          )}
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-[15px] sm:text-[17px] leading-snug',
            state === 'current'
              ? 'font-semibold text-kb-ink'
              : state === 'inactive'
                ? 'font-normal text-kb-ink-2'
                : 'font-normal text-kb-ink',
          )}
        >
          {title}
        </span>
        {subtitle ? (
          <span
            className={cn(
              'mt-0.5 block truncate text-[13px] sm:text-[15px] leading-snug',
              state === 'current' ? 'text-kb-amber' : 'text-kb-ink-2',
            )}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
      {trailing != null || chevron ? (
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {trailing != null ? (
            <span
              className={cn(
                'kb-tabular text-[14px] sm:text-[17px]',
                state === 'current' ? 'font-semibold text-kb-ink' : 'font-normal text-kb-ink-2',
              )}
            >
              {trailing}
            </span>
          ) : null}
          {chevron ? (
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-kb-ink-3" strokeWidth={2.25} />
          ) : null}
        </span>
      ) : null}
    </>
  );

  const sharedClass = cn(
    'relative flex w-full items-center gap-3 px-[18px] text-left font-kb-ui outline-none',
    subtitle ? 'min-h-[66px] py-2.5' : 'min-h-[54px] py-2',
    "after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden",
    icon && insetHairline ? 'after:left-[60px]' : 'after:left-[18px]',
    interactive &&
      'cursor-pointer border-0 bg-transparent transition-[background-color,opacity] duration-(--kb-dur-fast) hover:bg-kb-hover active:opacity-70 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-kb-ring',
    className,
  );

  if (asChild) {
    return (
      <Slot.Root data-slot="list-row" data-state={state} className={sharedClass} {...props}>
        {props.children}
      </Slot.Root>
    );
  }

  if (interactive) {
    return (
      <button
        type="button"
        data-slot="list-row"
        data-state={state}
        onClick={onClick}
        className={sharedClass}
        {...(props as ComponentProps<'button'>)}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-slot="list-row" data-state={state} className={sharedClass} {...props}>
      {content}
    </div>
  );
}

export type SingleRowPanelProps = Omit<ComponentProps<'div'>, 'title' | 'onClick'> & {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  chevron?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
};

/** Native 单行快捷面板：24px 玻璃瓦片、72px 高度、22px 琥珀图标与右箭头。 */
export function SingleRowPanel({
  icon,
  title,
  subtitle,
  chevron = true,
  onClick,
  className,
  ...props
}: SingleRowPanelProps) {
  const inner = (
    <>
      {icon ? (
        <span
          aria-hidden="true"
          className="flex w-[30px] shrink-0 items-center justify-center text-kb-amber [&_svg]:size-[22px] [&_svg]:shrink-0"
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] sm:text-[17px] font-semibold leading-snug text-kb-ink">
          {title}
        </span>
        {subtitle ? (
          <span className="mt-0.5 block truncate text-[13px] sm:text-[15px] text-kb-ink-2">{subtitle}</span>
        ) : null}
      </span>
      {chevron ? (
        <ChevronRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-kb-ink-3" strokeWidth={2.25} />
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <GlassPanel asChild material="glass" radius="tile">
        <button
          type="button"
          data-slot="single-row-panel"
          onClick={onClick}
          className={cn(
            'flex min-h-[72px] w-full cursor-pointer items-center gap-3.5 px-[18px] py-3 text-left font-kb-ui outline-none',
            'transition-[transform,opacity,background-color] duration-(--kb-dur-fast) ease-(--kb-ease-out) hover:bg-kb-glass-solid/85 active:scale-[0.985] active:opacity-70 motion-reduce:active:scale-100 motion-reduce:active:opacity-100',
            'focus-visible:ring-[3px] focus-visible:ring-kb-ring',
            className,
          )}
          {...(props as ComponentProps<'button'>)}
        >
          {inner}
        </button>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel
      data-slot="single-row-panel"
      material="glass"
      radius="tile"
      className={cn('flex min-h-[72px] items-center gap-3.5 px-[18px] py-3 font-kb-ui', className)}
      {...props}
    >
      {inner}
    </GlassPanel>
  );
}

export type StatTileProps = Omit<GlassPanelProps, 'radius' | 'children'> & {
  label: ReactNode;
  value?: string | number | undefined;
  unit?: string | undefined;
  unitPosition?: 'suffix' | 'prefix' | undefined;
  parts?: ReadonlyArray<FigurePart> | undefined;
  note?: ReactNode;
};

/** Native 统计瓦片：24px 玻璃瓦片、18×16px 内距、15px 灰标 + 36px 500 主数字 + 15px 注释。 */
export function StatTile({
  label,
  value,
  unit,
  unitPosition,
  parts,
  note,
  material = 'glass',
  className,
  ...props
}: StatTileProps) {
  return (
    <GlassPanel
      data-slot="stat-tile"
      material={material}
      radius="tile"
      className={cn('px-[18px] py-4 text-left font-kb-ui', className)}
      {...props}
    >
      <div className="text-[13px] sm:text-[15px] font-semibold text-kb-ink-2">{label}</div>
      <Figure size="tile" value={value} unit={unit} unitPosition={unitPosition} parts={parts} className="mt-1.5" />
      {note ? <div className="mt-0.5 text-[13px] sm:text-[15px] text-kb-ink-2">{note}</div> : null}
    </GlassPanel>
  );
}

export type StampItem = {
  label: ReactNode;
  value: ReactNode;
};

export type StampsProps = Omit<ComponentProps<'dl'>, 'children'> & {
  items: ReadonlyArray<StampItem>;
};

/** Native 面板底部三栏印章：左对齐 / 居中 / 右对齐，13px 灰标配 17px/600 等宽值。 */
export function Stamps({ items, className, ...props }: StampsProps) {
  return (
    <dl
      data-slot="stamps"
      className={cn(
        'm-0 grid gap-3 font-kb-ui',
        items.length === 3 ? 'grid-cols-3' : 'grid-flow-col auto-cols-fr',
        className,
      )}
      {...props}
    >
      {items.map((item, index) => {
        const align =
          items.length >= 3 && index === items.length - 1
            ? 'text-right'
            : items.length >= 3 && index > 0
              ? 'text-center'
              : 'text-left';
        return (
          <div key={index} className={cn('min-w-0', align)}>
            <dt className="truncate text-[12px] sm:text-[13px] font-normal text-kb-ink-2">{item.label}</dt>
            <dd className="m-0 mt-0.5 truncate text-[16px] sm:text-[17px] font-semibold text-kb-ink kb-tabular">
              {item.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
