import { ValidationError } from '@/lib/platform/errors';

import type { JobSchedule, ScheduleKind } from './types';

export interface ScheduleTiming {
  scheduleKind: ScheduleKind;
  intervalMinutes: number | null;
  timeOfDay: string | null;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  startAt: string;
  endAt: string | null;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const value = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formatterCache.set(timeZone, value);
  return value;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = formatter(timeZone).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = Number(values.get('year'));
  const month = Number(values.get('month'));
  const day = Number(values.get('day'));
  const hour = Number(values.get('hour'));
  const minute = Number(values.get('minute'));
  const second = Number(values.get('second'));
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function offsetMs(date: Date, timeZone: string): number {
  const parts = zonedParts(date, timeZone);
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    Math.floor(date.getTime() / 1000) * 1000
  );
}

function exactLocalMatch(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date | null {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const offset = offsetMs(new Date(guess), timeZone);
    guess = target - offset;
  }
  const candidates = [guess, guess - 3_600_000, guess + 3_600_000];
  const matching = candidates
    .map((candidate) => new Date(candidate))
    .filter((candidate) => {
      const parts = zonedParts(candidate, timeZone);
      return (
        parts.year === year &&
        parts.month === month &&
        parts.day === day &&
        parts.hour === hour &&
        parts.minute === minute
      );
    })
    .sort((a, b) => a.getTime() - b.getTime());
  return matching[0] ?? null;
}

/**
 * Converts a local wall-clock time to UTC. A nonexistent time during a DST
 * spring-forward gap shifts forward to the first valid minute; an ambiguous
 * fall-back time uses the earlier UTC instant.
 */
export function resolveLocalTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date | null {
  const exact = exactLocalMatch(year, month, day, hour, minute, timeZone);
  if (exact) return exact;
  for (let add = 1; add <= 180; add += 1) {
    const shifted = new Date(Date.UTC(year, month - 1, day, hour, minute) + add * 60_000);
    const candidate = exactLocalMatch(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth() + 1,
      shifted.getUTCDate(),
      shifted.getUTCHours(),
      shifted.getUTCMinutes(),
      timeZone,
    );
    if (candidate) return candidate;
  }
  return null;
}

export function parseTimeOfDay(value: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new ValidationError('Time of day must use 24-hour HH:MM format.');
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function localDateFor(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = zonedParts(date, timeZone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

function dateAfter(date: Date, after: Date, endAt: Date | null): Date | null {
  if (date.getTime() <= after.getTime()) return null;
  if (endAt && date.getTime() > endAt.getTime()) return null;
  return date;
}

export function nextScheduleOccurrence(schedule: ScheduleTiming, after: Date): Date | null {
  const startAt = new Date(schedule.startAt);
  const endAt = schedule.endAt ? new Date(schedule.endAt) : null;
  if (Number.isNaN(startAt.getTime())) throw new ValidationError('Schedule start is invalid.');
  if (endAt && Number.isNaN(endAt.getTime())) throw new ValidationError('Schedule end is invalid.');

  if (schedule.scheduleKind === 'once') {
    return dateAfter(startAt, after, endAt);
  }

  if (schedule.scheduleKind === 'hourly' || schedule.scheduleKind === 'interval') {
    const step =
      (schedule.scheduleKind === 'hourly' ? 60 : (schedule.intervalMinutes ?? 0)) * 60_000;
    if (step <= 0) throw new ValidationError('An interval schedule needs a positive interval.');
    if (startAt.getTime() > after.getTime()) return dateAfter(startAt, after, endAt);
    const steps = Math.ceil((after.getTime() - startAt.getTime()) / step);
    const candidate = new Date(startAt.getTime() + steps * step);
    return dateAfter(candidate, after, endAt);
  }

  if (!schedule.timeOfDay) throw new ValidationError('This schedule needs a time of day.');
  const { hour, minute } = parseTimeOfDay(schedule.timeOfDay);
  const base = startAt.getTime() > after.getTime() ? startAt : after;
  const baseDate = localDateFor(base, schedule.timezone);
  const limit = schedule.scheduleKind === 'monthly' ? 366 * 10 : 366 * 5;

  for (let offset = 0; offset <= limit; offset += 1) {
    const calendar = new Date(Date.UTC(baseDate.year, baseDate.month - 1, baseDate.day + offset));
    const year = calendar.getUTCFullYear();
    const month = calendar.getUTCMonth() + 1;
    const day = calendar.getUTCDate();

    if (schedule.scheduleKind === 'weekly' && calendar.getUTCDay() !== schedule.dayOfWeek) {
      continue;
    }
    if (schedule.scheduleKind === 'monthly') {
      const target = Math.min(schedule.dayOfMonth ?? 1, daysInMonth(year, month));
      if (day !== target) continue;
    }

    const candidate = resolveLocalTime(year, month, day, hour, minute, schedule.timezone);
    if (!candidate) continue;
    const accepted = dateAfter(candidate, after, endAt);
    if (accepted && accepted.getTime() >= startAt.getTime()) return accepted;
  }

  return null;
}

export function scheduleTiming(schedule: JobSchedule): ScheduleTiming {
  return {
    scheduleKind: schedule.scheduleKind,
    intervalMinutes: schedule.intervalMinutes,
    timeOfDay: schedule.timeOfDay,
    dayOfWeek: schedule.dayOfWeek,
    dayOfMonth: schedule.dayOfMonth,
    timezone: schedule.timezone,
    startAt: schedule.startAt,
    endAt: schedule.endAt,
  };
}

export function describeSchedule(schedule: ScheduleTiming): string {
  if (schedule.scheduleKind === 'once') {
    return `Once at ${schedule.startAt}`;
  }
  if (schedule.scheduleKind === 'hourly')
    return `Every hour at :${schedule.timeOfDay?.split(':')[1] ?? '00'}`;
  if (schedule.scheduleKind === 'interval') {
    return `Every ${schedule.intervalMinutes ?? 0} minutes`;
  }
  if (schedule.scheduleKind === 'daily')
    return `Every day at ${schedule.timeOfDay} (${schedule.timezone})`;
  if (schedule.scheduleKind === 'weekly') {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `Every ${names[schedule.dayOfWeek ?? 0]} at ${schedule.timeOfDay} (${schedule.timezone})`;
  }
  return `Every month on day ${schedule.dayOfMonth ?? 1} at ${schedule.timeOfDay} (${schedule.timezone})`;
}

export function validateScheduleTiming(input: ScheduleTiming): void {
  if (!isValidTimeZone(input.timezone)) {
    throw new ValidationError('The schedule time zone is not a valid IANA time zone.');
  }
  const startAt = new Date(input.startAt);
  if (Number.isNaN(startAt.getTime())) throw new ValidationError('The schedule start is invalid.');
  if (input.endAt) {
    const endAt = new Date(input.endAt);
    if (Number.isNaN(endAt.getTime()) || endAt.getTime() <= startAt.getTime()) {
      throw new ValidationError('The schedule end must be after its start.');
    }
  }
  if (input.scheduleKind === 'interval') {
    if (!input.intervalMinutes || input.intervalMinutes < 1 || input.intervalMinutes > 43_200) {
      throw new ValidationError('An interval must be between 1 minute and 30 days.');
    }
  }
  if (['daily', 'weekly', 'monthly'].includes(input.scheduleKind)) {
    if (!input.timeOfDay) throw new ValidationError('A time of day is required.');
    parseTimeOfDay(input.timeOfDay);
  }
  if (input.scheduleKind === 'weekly') {
    if (input.dayOfWeek === null || input.dayOfWeek < 0 || input.dayOfWeek > 6) {
      throw new ValidationError('A weekday between Sunday and Saturday is required.');
    }
  }
  if (input.scheduleKind === 'monthly') {
    if (input.dayOfMonth === null || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
      throw new ValidationError('A day of month between 1 and 31 is required.');
    }
  }
}
