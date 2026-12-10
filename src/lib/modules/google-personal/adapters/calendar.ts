import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { ValidationError } from '@/lib/platform/errors';

import { requestGoogleEmpty } from '../http';
import type {
  CalendarAttendee,
  CalendarAvailability,
  CalendarEvent,
  CalendarEventInput,
  CalendarEventListResult,
  CalendarEventTime,
  CalendarSummary,
  CalendarUpdateInput,
} from '../types';

const BASE = 'https://www.googleapis.com/calendar/v3';
const MAX_RECURRENCE_LINES = 10;

interface ApiEventTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface ApiEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: ApiEventTime;
  end?: ApiEventTime;
  recurrence?: string[];
  attendees?: {
    email?: string;
    displayName?: string;
    optional?: boolean;
    responseStatus?: string;
  }[];
  organizer?: { email?: string; displayName?: string };
  htmlLink?: string;
  hangoutLink?: string;
  created?: string;
  updated?: string;
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
}

interface ApiCalendar {
  id: string;
  summary?: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
  timeZone?: string;
}

function calendarId(value: string | undefined): string {
  return encodeURIComponent(value?.trim() || 'primary');
}

function eventTime(value: ApiEventTime | undefined): CalendarEventTime {
  return {
    ...(value?.date ? { date: value.date } : {}),
    ...(value?.dateTime ? { dateTime: value.dateTime } : {}),
    ...(value?.timeZone ? { timeZone: value.timeZone } : {}),
  };
}

function attendeesFromApi(value: ApiEvent['attendees']): CalendarAttendee[] {
  return (value ?? [])
    .filter((attendee) => attendee.email)
    .map((attendee) => ({
      email: attendee.email!,
      ...(attendee.displayName ? { displayName: attendee.displayName } : {}),
      ...(attendee.optional === undefined ? {} : { optional: attendee.optional }),
      ...(attendee.responseStatus ? { responseStatus: attendee.responseStatus } : {}),
    }));
}

function eventFromApi(calendar: string, event: ApiEvent): CalendarEvent {
  return {
    id: event.id,
    calendarId: calendar,
    status: event.status ?? 'confirmed',
    summary: event.summary ?? '(no title)',
    description: event.description ?? null,
    location: event.location ?? null,
    start: eventTime(event.start),
    end: eventTime(event.end),
    recurrence: event.recurrence ?? [],
    attendees: attendeesFromApi(event.attendees),
    organizer: event.organizer?.email ?? null,
    htmlLink: event.htmlLink ?? null,
    hangoutLink: event.hangoutLink ?? null,
    created: event.created ?? null,
    updated: event.updated ?? null,
    reminders: (event.reminders?.overrides ?? [])
      .filter(
        (reminder): reminder is { method: 'email' | 'popup'; minutes: number } =>
          (reminder.method === 'email' || reminder.method === 'popup') &&
          typeof reminder.minutes === 'number',
      )
      .map((reminder) => ({ method: reminder.method, minutes: reminder.minutes })),
  };
}

function eventBody(input: CalendarEventInput): Record<string, unknown> {
  const recurrence = (input.recurrence ?? []).slice(0, MAX_RECURRENCE_LINES);
  if (recurrence.some((line) => line.length > 1_000 || /[\r\n]/.test(line))) {
    throw new ValidationError('A recurrence rule line is invalid.');
  }
  return {
    summary: input.summary,
    ...(input.description ? { description: input.description } : {}),
    ...(input.location ? { location: input.location } : {}),
    start: {
      ...(input.start.date ? { date: input.start.date } : {}),
      ...(input.start.dateTime ? { dateTime: input.start.dateTime } : {}),
      ...((input.start.timeZone ?? input.timeZone)
        ? { timeZone: input.start.timeZone ?? input.timeZone }
        : {}),
    },
    end: {
      ...(input.end.date ? { date: input.end.date } : {}),
      ...(input.end.dateTime ? { dateTime: input.end.dateTime } : {}),
      ...((input.end.timeZone ?? input.timeZone)
        ? { timeZone: input.end.timeZone ?? input.timeZone }
        : {}),
    },
    ...(input.attendees?.length
      ? {
          attendees: input.attendees.map((attendee) => ({
            email: attendee.email,
            ...(attendee.displayName ? { displayName: attendee.displayName } : {}),
            ...(attendee.optional === undefined ? {} : { optional: attendee.optional }),
          })),
        }
      : {}),
    ...(recurrence.length ? { recurrence } : {}),
    ...(input.reminders?.length
      ? { reminders: { useDefault: false, overrides: input.reminders } }
      : {}),
  };
}

export interface CalendarEventQuery {
  calendarId?: string;
  timeMin?: string;
  timeMax?: string;
  query?: string;
  maxResults?: number;
  pageToken?: string;
  timeZone?: string;
}

export interface CalendarAvailabilityQuery {
  timeMin: string;
  timeMax: string;
  timeZone: string;
  calendarIds?: string[];
}

export interface CalendarAdapter {
  calendars(token: string): Promise<CalendarSummary[]>;
  listEvents(token: string, input: CalendarEventQuery): Promise<CalendarEventListResult>;
  getEvent(token: string, calendarId: string | undefined, eventId: string): Promise<CalendarEvent>;
  availability(token: string, input: CalendarAvailabilityQuery): Promise<CalendarAvailability>;
  createEvent(token: string, input: CalendarEventInput): Promise<CalendarEvent>;
  updateEvent(token: string, input: CalendarUpdateInput): Promise<CalendarEvent>;
  cancelEvent(token: string, calendarId: string | undefined, eventId: string): Promise<void>;
}

export function createCalendarAdapter(transport: WorkspaceTransport): CalendarAdapter {
  return {
    async calendars(token) {
      const params = new URLSearchParams({ maxResults: '250', minAccessRole: 'reader' });
      const result = await requestGoogleJson<{ items?: ApiCalendar[] }>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/users/me/calendarList?${params.toString()}`,
          accessToken: token,
        },
        'google-calendar',
      );
      return (result.items ?? []).map((item) => ({
        id: item.id,
        summary: item.summary ?? item.id,
        description: item.description ?? null,
        primary: item.primary === true,
        accessRole: item.accessRole ?? 'reader',
        timeZone: item.timeZone ?? null,
      }));
    },

    async listEvents(token, input) {
      const params = new URLSearchParams({
        maxResults: String(Math.min(input.maxResults ?? 25, 100)),
        singleEvents: 'true',
        orderBy: 'startTime',
      });
      if (input.timeMin) params.set('timeMin', input.timeMin);
      if (input.timeMax) params.set('timeMax', input.timeMax);
      if (input.query) params.set('q', input.query);
      if (input.pageToken) params.set('pageToken', input.pageToken);
      if (input.timeZone) params.set('timeZone', input.timeZone);
      const result = await requestGoogleJson<{
        items?: ApiEvent[];
        nextPageToken?: string;
        timeZone?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/calendars/${calendarId(input.calendarId)}/events?${params.toString()}`,
          accessToken: token,
        },
        'google-calendar',
      );
      return {
        events: (result.items ?? [])
          .filter((event) => event.status !== 'cancelled')
          .map((event) => eventFromApi(input.calendarId ?? 'primary', event)),
        nextPageToken: result.nextPageToken ?? null,
        timeZone: result.timeZone ?? null,
      };
    },

    async getEvent(token, calendar, eventId) {
      const result = await requestGoogleJson<ApiEvent>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/calendars/${calendarId(calendar)}/events/${encodeURIComponent(eventId)}`,
          accessToken: token,
        },
        'google-calendar',
      );
      return eventFromApi(calendar ?? 'primary', result);
    },

    async availability(token, input) {
      const result = await requestGoogleJson<{
        calendars?: Record<
          string,
          { busy?: { start: string; end: string }[]; errors?: { reason?: string }[] }
        >;
      }>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/freeBusy`,
          accessToken: token,
          ...googleJsonBody({
            timeMin: input.timeMin,
            timeMax: input.timeMax,
            timeZone: input.timeZone,
            items: (input.calendarIds ?? ['primary']).slice(0, 10).map((id) => ({ id })),
          }),
        },
        'google-calendar',
      );
      return {
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        timeZone: input.timeZone,
        calendars: Object.entries(result.calendars ?? {}).map(([id, entry]) => ({
          calendarId: id,
          busy: entry.busy ?? [],
          errors: (entry.errors ?? []).map((error) => error.reason ?? 'calendar_error'),
        })),
      };
    },

    async createEvent(token, input) {
      const result = await requestGoogleJson<ApiEvent>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/calendars/${calendarId(input.calendarId)}/events?sendUpdates=${input.attendees?.length ? 'all' : 'none'}`,
          accessToken: token,
          ...googleJsonBody(eventBody(input)),
        },
        'google-calendar',
      );
      return eventFromApi(input.calendarId ?? 'primary', result);
    },

    async updateEvent(token, input) {
      const body = eventBody(input as CalendarEventInput);
      const result = await requestGoogleJson<ApiEvent>(
        transport,
        {
          method: 'PATCH',
          url: `${BASE}/calendars/${calendarId(input.calendarId)}/events/${encodeURIComponent(input.eventId)}?sendUpdates=${input.attendees?.length ? 'all' : 'none'}`,
          accessToken: token,
          ...googleJsonBody(body),
        },
        'google-calendar',
      );
      return eventFromApi(input.calendarId ?? 'primary', result);
    },

    async cancelEvent(token, calendar, eventId) {
      await requestGoogleEmpty(
        transport,
        {
          method: 'DELETE',
          url: `${BASE}/calendars/${calendarId(calendar)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
          accessToken: token,
        },
        'google-calendar',
      );
    },
  };
}
