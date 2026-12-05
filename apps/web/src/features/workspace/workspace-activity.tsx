import { type BackendComponents, type BackendOperations, backendData } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Dialog, DialogTrigger } from '@dontskb/ui/kit/dialog';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { useMediaQuery } from '../../ui/use-media-query';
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
  writing: ['bg-kb-well', 'bg-kb-glow/45', 'bg-kb-glow/75', 'bg-kb-amber/75', 'bg-kb-amber'],
  agent: ['bg-kb-well', 'bg-kb-ink-3/50', 'bg-kb-ink-2/55', 'bg-kb-ink-2/85', 'bg-kb-ink'],
};

function useWideActivityCalendar() {
  return useMediaQuery(breakpoint, false);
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

function dayScore(day: ReturnType<typeof dayCounts>): number {
  const edited = isCount(day.editedPages) ? day.editedPages : 0;
  const captures = isCount(day.newCaptures) ? day.newCaptures : 0;
  const chats = isCount(day.activeConversations) ? day.activeConversations : 0;
  return edited + captures + chats;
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

function buildSmoothPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index]!;
    const next = points[index + 1]!;
    const midX = (current.x + next.x) / 2;
    d += ` C ${midX.toFixed(1)} ${current.y.toFixed(1)}, ${midX.toFixed(1)} ${next.y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
  }
  return d;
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
    <div className={cn('min-w-0', agent && 'lg:not-first:border-l-[0.5px] lg:border-kb-hairline lg:not-first:pl-6')}>
      <h3 className="m-0 mb-2 text-[13px] font-semibold text-kb-ink-2">{title}</h3>
      {available.length > 0 && (
        <dl className="m-0 grid auto-cols-fr grid-flow-col gap-3">
          {available.map(([label, value, compact], index) => {
            const align =
              available.length >= 3 && index === available.length - 1
                ? 'text-right lg:text-left'
                : available.length >= 3 && index > 0
                  ? 'text-center lg:text-left'
                  : 'text-left';
            return (
              <div key={label} className={cn('min-w-0', align)}>
                <dt className="truncate text-[12px] font-normal text-kb-ink-2 sm:text-[13px]">{label}</dt>
                <dd
                  title={countFormat.format(value)}
                  className="kb-tabular m-0 mt-0.5 whitespace-nowrap text-[17px] leading-tight font-semibold text-kb-ink sm:text-[20px]"
                >
                  {(compact ? tokenFormat : countFormat).format(value)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {model && <p className="m-0 mt-2 text-[12px] text-kb-ink-2 [overflow-wrap:anywhere]">常用模型 {model}</p>}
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
  const gradientId = useId();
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

  const { travelledPath, areaPath, futurePath, markerLeftPct, markerTopPct } = useMemo(() => {
    const scores = dates.map(date => dayScore(dayCounts(activityByDate.get(date))));
    const max = Math.max(1, ...scores);
    const width = 600;
    const height = 76;
    const baseY = 66;
    const topY = 14;
    const points = scores.map((score, index) => ({
      x: ((index + 0.5) / Math.max(1, shownDays)) * width,
      y: baseY - (score / max) * (baseY - topY),
    }));
    const selectedIndex = Math.max(
      0,
      dates.findIndex(date => date === selectedDate),
    );
    const travelledPoints = points.slice(0, selectedIndex + 1);
    const futurePoints = points.slice(selectedIndex);
    const travelled = buildSmoothPath(travelledPoints);
    const firstPt = travelledPoints[0];
    const lastPt = travelledPoints[travelledPoints.length - 1];
    const area =
      travelled && firstPt && lastPt
        ? `${travelled} L ${lastPt.x.toFixed(1)} ${baseY} L ${firstPt.x.toFixed(1)} ${baseY} Z`
        : '';
    const future = futurePoints.length > 1 ? buildSmoothPath(futurePoints) : '';
    const marker = points[selectedIndex] ?? { x: width / 2, y: baseY };
    return {
      travelledPath: travelled,
      areaPath: area,
      futurePath: future,
      markerLeftPct: (marker.x / width) * 100,
      markerTopPct: (marker.y / height) * 100,
    };
  }, [activityByDate, dates, selectedDate, shownDays]);

  return (
    <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
      <div role="group" aria-label="活动轨迹" className="grid gap-3 border-t-[0.5px] border-kb-hairline pt-3.5">
        {noActivity && <p className="m-0 text-[13px] text-kb-ink-2">所选范围暂无活动</p>}
        {(previous || next) && (
          <div className="flex items-center justify-between gap-2 text-[12px] text-kb-ink-2">
            <span>活动轨迹</span>
            <div className="flex min-w-0 items-center gap-1">
              <IconButton
                size="sm"
                label="上一组日期"
                icon={<ChevronLeft size={14} aria-hidden="true" />}
                disabled={!previous}
                onClick={() => setSelectedDay(start - 1)}
              />
              <span className="kb-tabular text-right">
                {start === end
                  ? windowDateLabel(activityIsoDate(start), currentYear)
                  : `${windowDateLabel(activityIsoDate(start), currentYear)}–${windowDateLabel(activityIsoDate(end), currentYear)}`}
              </span>
              <IconButton
                size="sm"
                label="下一组日期"
                icon={<ChevronRight size={14} aria-hidden="true" />}
                disabled={!next}
                onClick={() => setSelectedDay(Math.min(last, end + visibleDays))}
              />
            </div>
          </div>
        )}
        <div className="flex min-w-0 items-center justify-between gap-2 rounded-full bg-kb-well/75 px-3.5 py-2">
          <p
            aria-live="polite"
            aria-atomic="true"
            className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5"
          >
            <time className="kb-tabular shrink-0 text-[13.5px] font-semibold text-kb-ink" dateTime={selectedDate}>
              {selectedLabel}
            </time>
            {selectedStats && <span className="text-[12.5px] text-kb-ink-2">{selectedStats}</span>}
          </p>
          <DialogTrigger asChild>
            <Button variant="ghost" size="sm" className="shrink-0 text-kb-ink">
              查看当天 <ChevronRight size={14} aria-hidden="true" className="text-kb-ink-3" />
            </Button>
          </DialogTrigger>
        </div>

        <div role="group" aria-label="按日期查看工作区活动" className="grid gap-2">
          <div className="relative h-[76px] w-full overflow-visible" aria-hidden="true">
            <svg viewBox="0 0 600 76" preserveAspectRatio="none" className="block h-full w-full overflow-visible">
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--kb-glow)" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="var(--kb-glow)" stopOpacity="0.04" />
                </linearGradient>
              </defs>
              <line
                x1="0"
                y1="66"
                x2="600"
                y2="66"
                stroke="var(--kb-hairline)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
              {travelledPath && (
                <path
                  d={travelledPath}
                  fill="none"
                  stroke="var(--kb-amber)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {futurePath && (
                <path
                  d={futurePath}
                  fill="none"
                  stroke="var(--kb-ink-3)"
                  strokeWidth="2"
                  strokeDasharray="0.1 6"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            <span
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${markerLeftPct}%`, top: `${markerTopPct}%` }}
            >
              <span className="kb-now-glow absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgb(242_201_122/0.78)_0%,rgb(242_201_122/0)_70%)]" />
              <span className="relative flex size-[18px] items-center justify-center rounded-full bg-white shadow-kb-segment">
                <span className="size-[11px] rounded-full bg-kb-amber" />
              </span>
            </span>
          </div>

          <div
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
              const cellClass = 'w-full rounded-[4px] transition-[background-color,transform] duration-(--kb-dur-fast)';
              return (
                <button
                  type="button"
                  key={date}
                  ref={active ? selectedButton : undefined}
                  aria-label={dateText}
                  title={dateText}
                  aria-pressed={active}
                  tabIndex={active ? 0 : -1}
                  className="group/heatmap grid min-w-0 cursor-pointer appearance-none grid-cols-[minmax(0,1fr)] items-center gap-1 rounded-kb-track border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-amber"
                  onClick={() => setSelectedDay(start + index)}
                  onKeyDown={onCalendarKey}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      cellClass,
                      'h-3.5',
                      writingFill,
                      active && 'ring-2 ring-kb-amber ring-offset-1 ring-offset-kb-canvas',
                    )}
                  />
                  <span aria-hidden="true" className={cn(cellClass, 'h-1.5', agentFill, active && 'opacity-100')} />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'kb-tabular h-4 text-[11px] leading-4 text-kb-ink-2',
                      active && 'font-bold text-kb-ink',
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
    queryFn: async ({ signal }): Promise<{ range: ActivityRange; summary: ActivitySummary }> => {
      const isCurrent = authSession.createSessionGuard();
      const result = backendData(
        await client.GET('/api/v1/workspace/activity', {
          params: { query: { range, timeZone } },
          signal,
        }),
      );
      if (!isCurrent()) throw new Error('账号会话已改变。');
      return { range, summary: result };
    },
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
  const summary = query.data?.summary;
  const summaryRange = query.data?.range ?? range;
  return (
    <section
      aria-labelledby="workspace-activity-heading"
      className="kb-glass-clear kb-panel-enter grid min-w-0 gap-4 rounded-kb-hero-panel p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id="workspace-activity-heading" className="m-0 text-[15px] font-semibold text-kb-ink sm:text-[17px]">
            工作区活动
          </h2>
          {query.isFetching && summary && (
            <Spinner size="sm" label="正在加载工作区活动" aria-busy="true" className="size-3.5 text-kb-ink-2" />
          )}
        </div>
        <div
          role="group"
          aria-label="活动范围"
          className="inline-flex items-center gap-0.5 rounded-full bg-kb-well p-0.5"
        >
          {ranges.map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              size="sm"
              aria-pressed={range === key}
              className="h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-[12.5px] font-medium text-kb-ink-2 aria-pressed:bg-(--kb-segment-thumb) aria-pressed:font-semibold aria-pressed:text-kb-ink aria-pressed:shadow-kb-segment"
              onClick={() => setRange(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {query.isPending && !summary && (
        <div
          role="status"
          aria-label="正在加载工作区活动"
          aria-busy="true"
          className="grid min-h-[268px] gap-3.5 border-t-[0.5px] border-kb-hairline pt-3.5"
        >
          <Skeleton className="h-9 rounded-full" />
          <Skeleton className="h-[116px] rounded-kb-tile" />
          <div className="grid gap-4 border-t-[0.5px] border-kb-hairline pt-4 lg:grid-cols-2 lg:gap-6">
            <Skeleton className="h-[68px] rounded-kb-tile" />
            <Skeleton className="h-[68px] rounded-kb-tile" />
          </div>
        </div>
      )}
      {query.isError && (
        <div
          role="alert"
          className="grid justify-items-start gap-2 border-t-[0.5px] border-kb-hairline pt-3 text-[13px] text-kb-danger"
        >
          <p className="m-0">{summary ? '工作区活动刷新失败。' : '工作区活动暂时无法加载。'}</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            重试加载活动
          </Button>
        </div>
      )}
      {summary && (
        <>
          {Array.isArray(summary.days) && (
            <ActivityCalendar
              key={`${summaryRange}:${timeZone}:${today}`}
              summary={summary}
              accountId={accountId}
              timeZone={timeZone}
            />
          )}
          <div
            role="group"
            aria-label="所选范围合计"
            className="grid gap-4 empty:hidden border-t-[0.5px] border-kb-hairline pt-4 lg:auto-cols-fr lg:grid-flow-col lg:gap-6"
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
                ['已记录 Token', summary.knownTokens, true],
              ]}
            />
          </div>
        </>
      )}
    </section>
  );
}
