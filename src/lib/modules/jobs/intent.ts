import { ValidationError } from '@/lib/platform/errors';

import { jobTypeById } from './registry';
import { isValidTimeZone, resolveLocalTime, zonedParts } from './schedule';
import type { ScheduleKind } from './types';

export interface ScheduleIntentDraft {
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  scheduleKind: ScheduleKind;
  intervalMinutes: number | null;
  timeOfDay: string | null;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  startAt: string;
  endAt: string | null;
  missedPolicy: 'skip' | 'run_once' | 'fail';
  approvalRequired: boolean;
  requiresConfirmation: true;
  explanation: string;
  capabilities: readonly string[];
}

export interface ScheduleIntentResult {
  ok: boolean;
  clarification: string | null;
  draft: ScheduleIntentDraft | null;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function parseClock(text: string): { timeOfDay: string; hour: number; minute: number } | null {
  const explicit = /\b(?:at|by)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
  const bare = /\b(\d{1,2}):(\d{2})\b/.exec(text);
  const match = explicit ?? bare;
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  const suffix = (match[3] ?? '').toLowerCase();
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return {
    timeOfDay: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute,
  };
}

function localDate(
  now: Date,
  timeZone: string,
  addDays: number,
): { year: number; month: number; day: number } {
  const parts = zonedParts(now, timeZone);
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + addDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function onceAt(
  now: Date,
  timeZone: string,
  days: number,
  clock: { hour: number; minute: number },
): string {
  const date = localDate(now, timeZone, days);
  const resolved = resolveLocalTime(
    date.year,
    date.month,
    date.day,
    clock.hour,
    clock.minute,
    timeZone,
  );
  if (!resolved)
    throw new ValidationError('That local time does not exist in the owner time zone.');
  return resolved.toISOString();
}

function cleanMessage(text: string): string {
  const afterTo = /\bto\s+(.+)$/i.exec(text)?.[1];
  return (afterTo ?? text.replace(/^.*?\bremind me\b\s*/i, ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2_000);
}

function preview(
  input: Omit<ScheduleIntentDraft, 'requiresConfirmation' | 'explanation' | 'capabilities'>,
): ScheduleIntentResult {
  const type = jobTypeById(input.jobType);
  if (!type) return { ok: false, clarification: 'That job type is not registered.', draft: null };
  const frequency =
    input.scheduleKind === 'once'
      ? `once at ${input.startAt}`
      : input.scheduleKind === 'interval'
        ? `every ${input.intervalMinutes} minutes`
        : input.scheduleKind === 'hourly'
          ? 'every hour'
          : input.scheduleKind === 'daily'
            ? `every day at ${input.timeOfDay}`
            : input.scheduleKind === 'weekly'
              ? `every ${Object.keys(WEEKDAYS)[input.dayOfWeek ?? 0]} at ${input.timeOfDay}`
              : `every month on day ${input.dayOfMonth} at ${input.timeOfDay}`;
  return {
    ok: true,
    clarification: null,
    draft: {
      ...input,
      requiresConfirmation: true,
      capabilities: type.capabilityIds,
      explanation: `${frequency} (${input.timezone}). ${type.approvalPolicy === 'required' ? 'This schedule requires owner approval before each run.' : 'No approval is required for this schedule.'} Confirm before saving.`,
    },
  };
}

/**
 * Deterministic natural-language parser for the supported reminder and briefing
 * patterns. It never guesses a missing date, time or time zone.
 */
export function parseScheduleIntent(
  text: string,
  options: { now: Date; timeZone: string },
): ScheduleIntentResult {
  const normalized = text.trim();
  if (normalized.length < 4)
    return { ok: false, clarification: 'Describe when the schedule should run.', draft: null };
  if (!isValidTimeZone(options.timeZone)) {
    return {
      ok: false,
      clarification: 'The owner time zone is not valid. Set it in Settings first.',
      draft: null,
    };
  }
  const lower = normalized.toLowerCase();
  const clock = parseClock(lower);
  const isBriefing = /\b(daily briefing|briefing)\b/.test(lower);
  const isReminder = /\b(remind|reminder|notify me|review my)\b/.test(lower);

  let scheduleKind: ScheduleKind | null = null;
  let dayOfWeek: number | null = null;
  let dayOfMonth: number | null = null;
  let intervalMinutes: number | null = null;
  let startAt = options.now.toISOString();

  const interval = /\bevery\s+(\d{1,3})\s*(minutes?|hours?)\b/i.exec(lower);
  const weekday =
    /\b(?:every|each)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(lower);
  const monthDay = /\b(?:on\s+the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/.exec(lower);
  if (interval) {
    scheduleKind = 'interval';
    intervalMinutes =
      Number(interval[1]) * (interval[2]!.toLowerCase().startsWith('hour') ? 60 : 1);
  } else if (weekday) {
    scheduleKind = 'weekly';
    dayOfWeek = WEEKDAYS[weekday[1]!.toLowerCase()] ?? null;
  } else if (/\b(every month|monthly)\b/.test(lower)) {
    scheduleKind = 'monthly';
    dayOfMonth = monthDay ? Number(monthDay[1]) : null;
  } else if (/\b(every day|daily|each day)\b/.test(lower)) {
    scheduleKind = 'daily';
  } else if (/\b(tomorrow|today)\b/.test(lower)) {
    scheduleKind = 'once';
  } else if (/\b(hourly|every hour)\b/.test(lower)) {
    scheduleKind = 'hourly';
  }

  if (isBriefing) {
    if (!scheduleKind) scheduleKind = 'daily';
    if (scheduleKind !== 'daily' && scheduleKind !== 'once') {
      return {
        ok: false,
        clarification: 'A daily briefing supports a daily or one-time schedule.',
        draft: null,
      };
    }
  } else if (!isReminder) {
    return {
      ok: false,
      clarification:
        'I can schedule reminders and daily briefings from natural language. For research or project jobs, choose the job type explicitly in the schedule form.',
      draft: null,
    };
  }

  if (!scheduleKind) {
    return { ok: false, clarification: 'What date and frequency should this use?', draft: null };
  }

  if (scheduleKind !== 'interval' && !clock) {
    return {
      ok: false,
      clarification: 'What time should it run? Include a time such as 09:00 or 6pm.',
      draft: null,
    };
  }
  if (scheduleKind === 'monthly' && !dayOfMonth) {
    return { ok: false, clarification: 'Which day of the month should it run?', draft: null };
  }
  if (scheduleKind === 'weekly' && dayOfWeek === null) {
    return { ok: false, clarification: 'Which weekday should it run?', draft: null };
  }
  if (scheduleKind === 'once') {
    const days = /\btomorrow\b/.test(lower) ? 1 : 0;
    startAt = onceAt(options.now, options.timeZone, days, clock!);
    if (new Date(startAt).getTime() <= options.now.getTime()) {
      return {
        ok: false,
        clarification: 'That time has already passed. Choose a future time.',
        draft: null,
      };
    }
  }

  const message = cleanMessage(normalized);
  if (!isBriefing && message.length < 2) {
    return { ok: false, clarification: 'What should the reminder say?', draft: null };
  }
  const jobType = isBriefing ? 'daily.briefing' : 'reminder.deliver';
  return preview({
    jobType,
    title: isBriefing ? 'Daily briefing' : `Reminder: ${message.slice(0, 60)}`,
    description: isBriefing ? 'Daily briefing generated from available owner data.' : message,
    payload: isBriefing ? {} : { message, title: 'A E reminder' },
    scheduleKind,
    intervalMinutes,
    timeOfDay: clock?.timeOfDay ?? null,
    dayOfWeek,
    dayOfMonth,
    timezone: options.timeZone,
    startAt,
    endAt: null,
    missedPolicy: 'run_once',
    approvalRequired: false,
  });
}
