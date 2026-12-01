import { expect, it } from 'vitest';
import {
  dateTimeInput,
  formatScheduleDate,
  scheduleInstant,
  recurrenceLabel,
} from '../../../../src/features/personal-agent/schedules/schedule-time';

it('converts a wall time in the selected zone and rejects the DST spring gap', () => {
  expect(scheduleInstant('2099-12-05T09:30', 'Asia/Kathmandu')).toBe('2099-12-05T03:45:00.000Z');
  expect(scheduleInstant('2026-03-08T02:30', 'America/New_York')).toBeNull();
  expect(scheduleInstant('2026-03-08T03:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z');
});

it('preserves an existing instant in the repeated hour, including its seconds', () => {
  expect(scheduleInstant('2026-11-01T01:30', 'America/New_York', '2026-11-01T06:30:20.456Z')).toBe(
    '2026-11-01T06:30:20.456Z',
  );
  expect(scheduleInstant('2026-11-01T01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z');
});

it('describes common recurrences without misrepresenting advanced cron expressions', () => {
  expect(recurrenceLabel('0 18 * * 7')).toBe('每周日 18:00');
  expect(recurrenceLabel('0 18 * * 0')).toBe('每周日 18:00');
  expect(recurrenceLabel('0 18 * * *')).toBe('每天 18:00');
  expect(recurrenceLabel('15 9 * * 1-5')).toBe('周一至周五 09:15');
  expect(recurrenceLabel('*/10 * 1,15 * *')).toBe('按自定义周期执行');
});

it('keeps the receipt readable when the browser does not recognize a server time zone', () => {
  const instant = '2099-12-05T09:30:00Z';
  expect(formatScheduleDate(instant, 'Unknown/Zone')).toBe(instant);
  expect(dateTimeInput(instant, 'Unknown/Zone')).toBe('');
});
