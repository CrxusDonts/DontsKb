import { Button } from '../../ui/button';
import { Select } from '../../ui/select';
import type { CaptureFilters } from './capture-api';
import { captureKindLabels, captureSourceLabels } from './capture-card';
export const captureStateLabels = { pending: '未整理', organized: '已整理', archived: '已归档' } as const;
export function CaptureFiltersPanel({
  filters,
  onChange,
}: {
  filters: CaptureFilters;
  onChange: (value: CaptureFilters) => void;
}) {
  return (
    <nav
      className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto bg-panel px-4 py-5 text-foreground"
      aria-label="收集整理筛选"
    >
      <div>
        <a href="/" className="text-sm text-muted no-underline hover:text-accent">
          ← 返回知识库
        </a>
        <h2 className="mb-1 mt-6 text-lg">整理工作台</h2>
        <p className="m-0 text-xs leading-5 text-muted">让留下的内容成为可用的知识。</p>
      </div>
      <div className="flex flex-col gap-1" aria-label="整理状态">
        {Object.entries(captureStateLabels).map(([state, label]) => (
          <Button
            key={state}
            variant="ghost"
            className="min-h-11 w-full justify-start aria-[pressed=true]:bg-selected aria-[pressed=true]:text-accent"
            aria-pressed={!filters.trashed && (filters.organizationState ?? 'pending') === state}
            onClick={() => {
              const { trashed: _trashed, unorganized: _unorganized, ...rest } = filters;
              onChange({ ...rest, organizationState: state as keyof typeof captureStateLabels });
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-2 text-xs text-muted">
          类型
          <Select
            value={filters.kind ?? ''}
            aria-label="按类型筛选"
            onValueChange={value => {
              const next = { ...filters };
              if (value) next.kind = value as NonNullable<CaptureFilters['kind']>;
              else delete next.kind;
              onChange(next);
            }}
          >
            <option value="">全部类型</option>
            {Object.entries(captureKindLabels).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-2 text-xs text-muted">
          来源
          <Select
            value={filters.source ?? ''}
            aria-label="按来源筛选"
            onValueChange={value => {
              const next = { ...filters };
              if (value) next.source = value as NonNullable<CaptureFilters['source']>;
              else delete next.source;
              onChange(next);
            }}
          >
            <option value="">全部来源</option>
            {Object.entries(captureSourceLabels).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <Button
        variant="ghost"
        className="mt-auto min-h-11 justify-start text-muted"
        aria-pressed={Boolean(filters.trashed)}
        onClick={() => onChange({ trashed: true })}
      >
        收集回收站
      </Button>
    </nav>
  );
}
