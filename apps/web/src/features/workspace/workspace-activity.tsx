import { type BackendComponents, type BackendOperations, backendData } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Dialog, DialogTrigger } from '@dontskb/ui/kit/dialog';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { authSession } from '../auth/auth-client';
import { type ActivityClock, activityDateLabel, activityDateNumber, activityIsoDate } from './workspace-activity-date';
import { WorkspaceActivityDay } from './workspace-activity-day';

type ActivityRange = BackendOperations['getWorkspaceActivity']['parameters']['query']['range'];
type ActivitySummary = BackendComponents['schemas']['WorkspaceActivitySummary'];

const ranges = [
  ['7d', '7 天'],
  ['30d', '30 天'],
  ['all', '全部'],
] as const satisfies ReadonlyArray<readonly [ActivityRange, string]>;
const countFormat = new Intl.NumberFormat('zh-CN');
const tokenFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
const breakpoint = '(min-width: 1024px)';
const fill = {
  writing: [
    'bg-kb-subtle',
    'bg-kb-control',
    'bg-[color-mix(in_srgb,var(--kb-fg-muted)_42%,var(--kb-subtle))]',
    'bg-[color-mix(in_srgb,var(--kb-accent)_57%,var(--kb-surface))]',
    'bg-kb-accent',
  ],
  agent: [
    'bg-kb-subtle',
    'bg-kb-control',
    'bg-[color-mix(in_srgb,var(--kb-fg-muted)_42%,var(--kb-subtle))]',
    'bg-kb-fg-muted',
    'bg-kb-fg',
  ],
};

function useWideActivityCalendar() {
  const [wide, setWide] = useState(() => window.matchMedia?.(breakpoint).matches ?? true);
  useEffect(() => {
    const media = window.matchMedia?.(breakpoint);
    if (!media) return;
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

function windowDateLabel(date: string, currentYear: string) {
  return activityDateLabel(date, date.slice(0, 4) !== currentYear);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

type ActivityDay = ActivitySummary['days'][number];

function dayCounts(day: ActivityDay | undefined) {
  // 服务端省略范围内活动为零的日期。
  return day ?? { editedPages: 0, newCaptures: 0, activeConversations: 0 };
}

function describeDay({ editedPages, newCaptures, activeConversations }: ReturnType<typeof dayCounts>) {
  if (editedPages === 0 && newCaptures === 0 && activeConversations === 0) return '当天没有活动';
  return [
    isCount(editedPages) && `编辑 ${editedPages} 篇`,
    isCount(newCaptures) && `收集 ${newCaptures} 条`,
    isCount(activeConversations) && `会话 ${activeConversations} 个`,
  ]
    .filter(Boolean)
    .join(' · ');
}

type Metric = readonly [label: string, value: number | null, compact?: boolean];

function ActivityMetrics({
  title,
  metrics,
  agent = false,
  model,
}: {
  title: string;
  metrics: readonly Metric[];
  agent?: boolean;
  model?: string | null;
}) {
  const available = metrics.filter((entry): entry is readonly [string, number, boolean?] => isCount(entry[1]));
  if (!available.length && !model) return null;
  return (
    <div className={cn('min-w-0', agent && 'lg:not-first:border-l lg:border-kb-line lg:not-first:pl-6')}>
      <h3 className="m-0 mb-2 flex items-center gap-1.5 text-[13px] font-medium text-kb-fg-muted lg:mb-3">
        <span
          className={cn('size-1.5 rounded-full lg:hidden', agent ? 'bg-kb-accent' : 'bg-kb-fg')}
          aria-hidden="true"
        />
        {title}
      </h3>
      {available.length > 0 && (
        <dl className="m-0 grid auto-cols-fr grid-flow-col divide-x divide-kb-line rounded-lg border border-kb-line bg-kb-panel py-2 text-center lg:divide-none lg:rounded-none lg:border-0 lg:bg-transparent lg:py-0 lg:text-left">
          {available.map(([label, value, compact]) => (
            <div key={label} className="flex min-w-0 flex-col-reverse gap-0.5 px-0.5 lg:gap-1.5 lg:px-0">
              <dt className="text-[11px] text-kb-fg-muted">{label}</dt>
              <dd
                title={countFormat.format(value)}
                className="m-0 text-[20px] leading-tight font-semibold tabular-nums [overflow-wrap:anywhere] lg:font-kb-serif lg:text-[26px] lg:font-medium"
              >
                {(compact ? tokenFormat : countFormat).format(value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {model && <p className="m-0 mt-2 text-[12px] text-kb-fg-muted [overflow-wrap:anywhere]">常用模型 {model}</p>}
    </div>
  );
}

function ActivityCalendar({
  summary,
  accountId,
  timeZone,
}: {
  summary: ActivitySummary;
  accountId: string;
  timeZone: string;
}) {
  const wide = useWideActivityCalendar();
  const visibleDays = wide ? 30 : 7;
  const first = activityDateNumber(summary.from);
  const last = activityDateNumber(summary.to);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const selected = selectedDay === null ? last : Math.max(first, Math.min(last, selectedDay));
  const selectedDate = activityIsoDate(selected);
  const currentYear = summary.to.slice(0, 4);
  const selectedLabel = windowDateLabel(selectedDate, currentYear);
  const end = last - Math.floor((last - selected) / visibleDays) * visibleDays;
  const start = Math.max(first, end - visibleDays + 1);
  const shownDays = end - start + 1;
  const dates = Array.from({ length: shownDays }, (_, index) => activityIsoDate(start + index));
  const activityByDate = useMemo(() => new Map(summary.days.map(day => [day.date, day])), [summary.days]);
  const selectedStats = describeDay(dayCounts(activityByDate.get(selectedDate)));
  const selectedButton = useRef<HTMLButtonElement>(null);
  const shouldMoveFocus = useRef(false);

  useLayoutEffect(() => {
    if (shouldMoveFocus.current) {
      shouldMoveFocus.current = false;
      selectedButton.current?.focus();
    }
  }, [selected]);

  function onCalendarKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const positions: Record<string, number | undefined> = {
      ArrowLeft: selected - 1,
      ArrowRight: selected + 1,
      Home: start,
      End: end,
    };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next >= first && next <= last && next !== selected) {
      shouldMoveFocus.current = true;
      setSelectedDay(next);
    }
  }

  const noActivity = summary.days.length === 0 && summary.modelRequests === 0;
  const previous = start > first;
  const next = end < last;
  const writeLabel = '写作与收集';
  return (
    <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
      <div role="group" aria-label="活动轨迹" className="grid gap-2.5 border-t border-kb-line pt-3 lg:pt-4">
        {noActivity && <p className="m-0 text-[12px] text-kb-fg-muted">所选范围暂无活动</p>}
        {(previous || next) && (
          <div className="flex items-center justify-between gap-1.5 text-[12px] text-kb-fg-muted">
            <span>活动轨迹</span>
            <div className="flex min-w-0 items-center gap-0.5 sm:gap-1.5">
              <IconButton
                size="sm"
                label="上一组日期"
                icon={<ChevronLeft aria-hidden="true" />}
                disabled={!previous}
                onClick={() => setSelectedDay(start - 1)}
              />
              <span className="text-right tabular-nums">
                {start === end
                  ? windowDateLabel(activityIsoDate(start), currentYear)
                  : `${windowDateLabel(activityIsoDate(start), currentYear)}–${windowDateLabel(activityIsoDate(end), currentYear)}`}
              </span>
              <IconButton
                size="sm"
                label="下一组日期"
                icon={<ChevronRight aria-hidden="true" />}
                disabled={!next}
                onClick={() => setSelectedDay(Math.min(last, end + visibleDays))}
              />
            </div>
          </div>
        )}
        <div className="flex min-w-0 items-center justify-between gap-2 rounded-kb-control bg-kb-subtle px-3 py-2">
          <p
            aria-live="polite"
            aria-atomic="true"
            className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5"
          >
            <time className="shrink-0 text-sm font-semibold text-kb-fg" dateTime={selectedDate}>
              {selectedLabel}
            </time>
            {selectedStats && <span className="text-[12px] text-kb-fg-muted">{selectedStats}</span>}
          </p>
          <DialogTrigger asChild>
            <Button variant="ghost" size="sm" className="shrink-0 text-kb-fg">
              查看当天 <ArrowRight aria-hidden="true" />
            </Button>
          </DialogTrigger>
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:gap-3">
          <div
            aria-hidden="true"
            className="grid content-start gap-1.5 pt-[1.375rem] text-[11px] text-kb-fg-muted lg:pt-0"
          >
            <span className="flex h-6 items-center">{writeLabel}</span>
            <span className="flex h-6 items-center">Agent</span>
          </div>
          <div
            role="group"
            aria-label="按日期查看工作区活动"
            className="grid grid-cols-[repeat(var(--activity-days),minmax(0,1fr))] gap-1 lg:gap-1.5"
            style={{ '--activity-days': shownDays } as CSSProperties}
          >
            {dates.map((date, index) => {
              const day = dayCounts(activityByDate.get(date));
              const writingFill =
                isCount(day.editedPages) && isCount(day.newCaptures)
                  ? fill.writing[Math.min(4, day.editedPages + day.newCaptures)]
                  : undefined;
              const agentFill = isCount(day.activeConversations)
                ? fill.agent[Math.min(4, day.activeConversations)]
                : undefined;
              const active = date === selectedDate;
              const dateText = [activityDateLabel(date, true), describeDay(day)].filter(Boolean).join('，');
              const markDate =
                !wide || shownDays < 10 || index === shownDays - 1 || (index % 7 === 0 && index <= shownDays - 4);
              const cellClass =
                'h-6 w-full rounded-[4px] transition-colors group-hover/heatmap:ring-1 group-hover/heatmap:ring-kb-fg-muted';
              const outline = active && 'outline-1 outline-offset-1 outline-kb-fg';
              return (
                <button
                  type="button"
                  key={date}
                  ref={active ? selectedButton : undefined}
                  aria-label={dateText}
                  title={dateText}
                  aria-pressed={active}
                  tabIndex={active ? 0 : -1}
                  className="group/heatmap grid min-w-0 cursor-pointer appearance-none grid-cols-[minmax(0,1fr)] items-center gap-1.5 rounded-[4px] border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-accent"
                  onClick={() => setSelectedDay(start + index)}
                  onKeyDown={onCalendarKey}
                >
                  <span aria-hidden="true" className={cn(cellClass, writingFill, writingFill && outline)} />
                  <span aria-hidden="true" className={cn(cellClass, agentFill, agentFill && outline)} />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'order-first h-4 text-[10px] leading-4 tabular-nums text-kb-fg-muted lg:order-last',
                      active && 'font-semibold text-kb-fg',
                      wide && shownDays >= 10 && (index === shownDays - 1 ? 'justify-self-end' : 'justify-self-start'),
                    )}
                  >
                    {markDate ? (wide ? date.slice(5).replace('-', '.') : Number(date.slice(8))) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {detailOpen && (
        <WorkspaceActivityDay
          key={selectedDate}
          date={selectedDate}
          dateLabel={selectedLabel}
          timeZone={timeZone}
          accountId={accountId}
        />
      )}
    </Dialog>
  );
}

export function WorkspaceActivity({
  accountId,
  clock: { today, timeZone },
}: {
  accountId: string;
  clock: ActivityClock;
}) {
  const client = useBackendClient();
  const [range, setRange] = useState<ActivityRange>('30d');
  const query = useQuery({
    queryKey: queryKeys.workspaceActivity.summary(getPlatform().apiOrigin, accountId, timeZone, today, range),
    queryFn: async ({ signal }): Promise<ActivitySummary> => {
      const isCurrent = authSession.createSessionGuard();
      const result = backendData(
        await client.GET('/api/v1/workspace/activity', {
          params: { query: { range, timeZone } },
          signal,
        }),
      );
      if (!isCurrent()) throw new Error('账号会话已改变。');
      return result;
    },
    retry: false,
    staleTime: 0,
  });
  const summary = query.data;
  return (
    <section
      aria-labelledby="workspace-activity-heading"
      className="grid min-w-0 gap-3.5 rounded-kb-card border border-kb-line bg-kb-surface p-3.5 shadow-kb-card sm:p-5 lg:gap-4 lg:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id="workspace-activity-heading" className="m-0 font-kb-serif text-[17px] font-semibold">
          工作区活动
        </h2>
        <div
          role="group"
          aria-label="活动范围"
          className="inline-flex items-center gap-0.5 rounded-kb-control bg-kb-subtle p-0.5"
        >
          {ranges.map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              size="sm"
              aria-pressed={range === key}
              className="h-6 rounded-kb-menu-item px-2 text-kb-fg-muted aria-pressed:bg-kb-surface aria-pressed:text-kb-fg aria-pressed:shadow-xs"
              onClick={() => setRange(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {query.isPending && (
        <div role="status" aria-label="正在加载工作区活动" aria-busy="true" className="grid gap-3 py-1">
          <Skeleton className="h-16 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
        </div>
      )}
      {query.isError && (
        <div
          role="alert"
          className="grid justify-items-start gap-2 border-t border-kb-line pt-3 text-[13px] text-kb-danger"
        >
          <p className="m-0">{summary ? '工作区活动刷新失败。' : '工作区活动暂时无法加载。'}</p>
          <Button size="sm" onClick={() => void query.refetch()}>
            重试加载活动
          </Button>
        </div>
      )}
      {summary && (
        <>
          {Array.isArray(summary.days) && (
            <ActivityCalendar
              key={`${range}:${timeZone}:${today}`}
              summary={summary}
              accountId={accountId}
              timeZone={timeZone}
            />
          )}
          <div
            role="group"
            aria-label="所选范围合计"
            className="grid gap-3.5 empty:hidden border-t border-kb-line pt-3 lg:auto-cols-fr lg:grid-flow-col lg:gap-6 lg:pt-4"
          >
            <ActivityMetrics
              title="写作与收集"
              metrics={[
                ['编辑页面', summary.editedPages],
                ['新增收集', summary.newCaptures],
                ['活跃天数', summary.activeDays],
              ]}
            />
            <ActivityMetrics
              agent
              title="Agent 用量"
              model={summary.topModel?.trim() || null}
              metrics={[
                ['活跃会话', summary.activeConversations],
                ['模型请求尝试', summary.modelRequests],
                ['Token 用量', summary.unknownRequests === 0 ? summary.knownTokens : null, true],
              ]}
            />
          </div>
        </>
      )}
    </section>
  );
}
