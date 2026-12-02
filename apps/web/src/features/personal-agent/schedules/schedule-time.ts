const week = '日一二三四五六日';
const custom = '按自定义周期执行';

export function recurrenceLabel(cron: string | null): string {
  const match = /^(\d{1,2})\s+(\d{1,2})\s+(\*|\d{1,2})\s+\*\s+(\*|[0-7]|1-5)$/.exec(cron?.trim() ?? '');
  if (!match) return custom;
  const [, minute, hour, day, weekday] = match;
  const time = `${hour!.padStart(2, '0')}:${minute!.padStart(2, '0')}`;
  if (day !== '*') return weekday === '*' ? `每月 ${Number(day)} 日 ${time}` : custom;
  if (weekday === '1-5') return `周一至周五 ${time}`;
  if (weekday === '*') return `每天 ${time}`;
  return `每周${week[Number(weekday)]} ${time}`;
}

function wallFormatter(timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function wallTime(format: Intl.DateTimeFormat, instant: Date) {
  const parts = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function dateTimeInput(instant: string | null, zone: string) {
  try {
    return instant ? wallTime(wallFormatter(zone), new Date(instant)) : '';
  } catch {
    // Server and browser may ship different time zone databases.
    return '';
  }
}

export function scheduleInstant(wall: string, zone: string, original?: string | null): string | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(wall)) return null;
  const local = Date.parse(wall + 'Z');
  if (!Number.isFinite(local)) return null;
  const format = wallFormatter(zone);
  if (original && wallTime(format, new Date(original)) === wall) return original;
  // Sample each side of a possible clock change. A gap has no matching instant.
  // During the repeated hour the earlier instant is selected for a new time.
  const day = 86_400_000;
  for (const sample of [local - day, local + day]) {
    const offset = Date.parse(wallTime(format, new Date(sample)) + 'Z') - sample;
    const candidate = new Date(local - offset);
    if (wallTime(format, candidate) === wall) return candidate.toISOString();
  }
  return null;
}

export function formatLocalScheduleDate(instant: string) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${formatScheduleDate(instant, zone)} · ${zone}`;
}

export function formatScheduleDate(instant: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(instant));
  } catch {
    return instant;
  }
}
