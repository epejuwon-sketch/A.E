// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { parseScheduleIntent } from '@/lib/modules/jobs/intent';
import {
  isValidTimeZone,
  nextScheduleOccurrence,
  resolveLocalTime,
  validateScheduleTiming,
  type ScheduleTiming,
} from '@/lib/modules/jobs/schedule';
import { ValidationError } from '@/lib/platform/errors';

function daily(overrides: Partial<ScheduleTiming> = {}): ScheduleTiming {
  return {
    scheduleKind: 'daily',
    intervalMinutes: null,
    timeOfDay: '09:00',
    dayOfWeek: null,
    dayOfMonth: null,
    timezone: 'UTC',
    startAt: '2026-01-01T00:00:00.000Z',
    endAt: null,
    ...overrides,
  };
}

describe('timezone-aware schedule calculation', () => {
  it('validates IANA zones without guessing', () => {
    expect(isValidTimeZone('Africa/Lagos')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });

  it('finds the next daily occurrence in the owner time zone', () => {
    const next = nextScheduleOccurrence(
      daily({ timezone: 'Africa/Lagos', timeOfDay: '09:00' }),
      new Date('2026-01-01T07:00:00.000Z'),
    );
    expect(next?.toISOString()).toBe('2026-01-01T08:00:00.000Z');
  });

  it('moves to the next day when today’s time has passed', () => {
    const next = nextScheduleOccurrence(
      daily({ timezone: 'Africa/Lagos', timeOfDay: '09:00' }),
      new Date('2026-01-01T09:00:00.000Z'),
    );
    expect(next?.toISOString()).toBe('2026-01-02T08:00:00.000Z');
  });

  it('handles a DST spring-forward gap deterministically', () => {
    const resolved = resolveLocalTime(2026, 3, 8, 2, 30, 'America/New_York');
    expect(resolved).not.toBeNull();
    const localHour = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(resolved!);
    expect(localHour).toBe('03');
  });

  it('uses the earlier UTC instant for an ambiguous fall-back time', () => {
    const resolved = resolveLocalTime(2026, 11, 1, 1, 30, 'America/New_York');
    expect(resolved?.toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('supports weekly and monthly schedules', () => {
    const weekly = nextScheduleOccurrence(
      daily({ scheduleKind: 'weekly', dayOfWeek: 1, timeOfDay: '09:00' }),
      new Date('2026-01-01T00:00:00.000Z'),
    );
    expect(weekly?.toISOString()).toBe('2026-01-05T09:00:00.000Z');

    const monthly = nextScheduleOccurrence(
      daily({ scheduleKind: 'monthly', dayOfMonth: 31, timeOfDay: '09:00' }),
      new Date('2026-01-01T00:00:00.000Z'),
    );
    expect(monthly?.toISOString()).toBe('2026-01-31T09:00:00.000Z');
  });

  it('clamps monthly day 31 to the last day of shorter months', () => {
    const next = nextScheduleOccurrence(
      daily({ scheduleKind: 'monthly', dayOfMonth: 31, timeOfDay: '09:00' }),
      new Date('2026-02-01T00:00:00.000Z'),
    );
    expect(next?.toISOString()).toBe('2026-02-28T09:00:00.000Z');
  });

  it('rejects impossible timing instead of inventing a fallback', () => {
    expect(() => validateScheduleTiming(daily({ timezone: 'Mars/Olympus' }))).toThrow(
      ValidationError,
    );
    expect(() => validateScheduleTiming(daily({ timeOfDay: '25:00' }))).toThrow(ValidationError);
    expect(() =>
      validateScheduleTiming(daily({ scheduleKind: 'interval', intervalMinutes: 0 })),
    ).toThrow(ValidationError);
  });
});

describe('natural-language schedule intent', () => {
  const now = new Date('2026-01-01T08:00:00.000Z');

  it('parses a weekly reminder and makes confirmation explicit', () => {
    const result = parseScheduleIntent('Remind me every Monday at 09:00 to review CARAVAN', {
      now,
      timeZone: 'Africa/Lagos',
    });
    expect(result.ok).toBe(true);
    expect(result.draft).toMatchObject({
      jobType: 'reminder.deliver',
      scheduleKind: 'weekly',
      dayOfWeek: 1,
      timeOfDay: '09:00',
      timezone: 'Africa/Lagos',
      requiresConfirmation: true,
    });
    expect(result.draft?.payload.message).toBe('review CARAVAN');
  });

  it('parses a daily briefing', () => {
    const result = parseScheduleIntent('Daily briefing at 8am', {
      now,
      timeZone: 'UTC',
    });
    expect(result.draft).toMatchObject({
      jobType: 'daily.briefing',
      scheduleKind: 'daily',
      timeOfDay: '08:00',
    });
  });

  it('asks for a missing time instead of guessing', () => {
    const result = parseScheduleIntent('Remind me tomorrow to call the bank', {
      now,
      timeZone: 'UTC',
    });
    expect(result.ok).toBe(false);
    expect(result.clarification).toMatch(/time/i);
  });

  it('asks for a missing day of month instead of using the hour', () => {
    const result = parseScheduleIntent('Remind me monthly at 09:00 to review the plan', {
      now,
      timeZone: 'UTC',
    });
    expect(result.ok).toBe(false);
    expect(result.draft).toBeNull();
  });

  it('does not pretend unsupported research jobs are reminders', () => {
    const result = parseScheduleIntent('Check my research project every Monday at 09:00', {
      now,
      timeZone: 'UTC',
    });
    expect(result.ok).toBe(false);
    expect(result.clarification).toMatch(/research/i);
  });
});
