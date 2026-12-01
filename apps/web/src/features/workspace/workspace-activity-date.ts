import { useEffect, useState } from 'react';

const dayMs = 86_400_000;

export function activityDateNumber(date: string) {
  return Date.parse(date) / dayMs;
}

export function activityIsoDate(day: number) {
  return new Date(day * dayMs).toISOString().slice(0, 10);
}

export function activityDateLabel(date: string, includeYear = false) {
  const [year, month, day] = date.split('-');
  return `${includeYear ? `${year} 年 ` : ''}${Number(month)} 月 ${Number(day)} 日`;
}

function readActivityClock(now: Date) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return {
    today: `${now.getFullYear()}-${month}-${day}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}

export type ActivityClock = ReturnType<typeof readActivityClock>;

export function useActivityClock(): ActivityClock {
  const [clock, setClock] = useState(() => readActivityClock(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      const now = new Date();
      const next = readActivityClock(now);
      setClock(current => (current.today === next.today && current.timeZone === next.timeZone ? current : next));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      clearTimeout(timer);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime());
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return clock;
}
