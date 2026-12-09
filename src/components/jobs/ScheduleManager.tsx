'use client';

import { useCallback, useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { api, ApiError } from '@/lib/client/api';
import type {
  JobSchedule,
  JobScheduleDetail,
  RegisteredJobTypeSummary,
  ScheduleKind,
} from '@/lib/modules/jobs';
import type { ScheduleIntentDraft } from '@/lib/modules/jobs/intent';

import { formatDateTime, label, scheduleSummary, scheduleTone } from './format';

type SchedulesResponse = { schedules: JobSchedule[]; requestId: string };
type ScheduleResponse = { schedule: JobScheduleDetail; requestId: string };
type IntentResponse = {
  ok: boolean;
  clarification: string | null;
  draft: ScheduleIntentDraft | null;
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ScheduleManager({
  types,
  onChanged,
}: {
  types: RegisteredJobTypeSummary[];
  onChanged: () => void;
}) {
  const runnable = types.filter((type) => type.runnable);
  const [schedules, setSchedules] = useState<JobSchedule[]>([]);
  const [expanded, setExpanded] = useState<JobScheduleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [jobType, setJobType] = useState(runnable[0]?.id ?? 'reminder.deliver');
  const [title, setTitle] = useState('Daily briefing');
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('daily');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [timezone, setTimezone] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [missedPolicy, setMissedPolicy] = useState<'skip' | 'run_once' | 'fail'>('run_once');
  const [reminderMessage, setReminderMessage] = useState('');
  const [researchId, setResearchId] = useState('');
  const [actionTitle, setActionTitle] = useState('');
  const [actionSummary, setActionSummary] = useState('');

  const [intentText, setIntentText] = useState('');
  const [intent, setIntent] = useState<IntentResponse | null>(null);
  const [intentBusy, setIntentBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.get<SchedulesResponse>('/api/schedules');
      setSchedules(result.schedules);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Schedules could not be loaded.');
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  const selectedType = runnable.find((type) => type.id === jobType);

  function payloadFor(type: string): Record<string, unknown> {
    if (type === 'reminder.deliver')
      return { message: reminderMessage, ...(title ? { title } : {}) };
    if (type === 'research.execute' || type === 'research.continue') return { researchId };
    if (type === 'automation.owner_approved') return { actionTitle, actionSummary };
    return {};
  }

  async function createSchedule(body: Record<string, unknown>): Promise<void> {
    setBusy('create');
    setError(null);
    try {
      await api.post('/api/schedules', body);
      setNotice('Schedule saved. Its next execution is shown below.');
      setIntent(null);
      await load();
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The schedule could not be saved.');
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (scheduleKind === 'once' && !startAt) {
      setError('A one-time schedule needs a start date and time.');
      return;
    }
    const payload = payloadFor(jobType);
    if (jobType === 'reminder.deliver' && !reminderMessage.trim()) {
      setError('A reminder needs a message.');
      return;
    }
    if ((jobType === 'research.execute' || jobType === 'research.continue') && !researchId.trim()) {
      setError('A research job needs an existing research id.');
      return;
    }
    await createSchedule({
      jobType,
      title,
      description: undefined,
      payload,
      scheduleKind,
      intervalMinutes: scheduleKind === 'interval' ? intervalMinutes : null,
      timeOfDay: ['daily', 'weekly', 'monthly'].includes(scheduleKind) ? timeOfDay : null,
      dayOfWeek: scheduleKind === 'weekly' ? dayOfWeek : null,
      dayOfMonth: scheduleKind === 'monthly' ? dayOfMonth : null,
      timezone: timezone.trim() || null,
      startAt: startAt ? new Date(startAt).toISOString() : undefined,
      endAt: endAt ? new Date(endAt).toISOString() : null,
      missedPolicy,
      approvalRequired: selectedType?.approvalPolicy === 'required',
    });
  }

  async function interpret(): Promise<void> {
    setIntentBusy(true);
    setError(null);
    try {
      const result = await api.post<IntentResponse>('/api/schedules/parse', { text: intentText });
      setIntent(result);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'That description could not be interpreted.',
      );
    } finally {
      setIntentBusy(false);
    }
  }

  async function createFromIntent(draft: ScheduleIntentDraft): Promise<void> {
    await createSchedule({
      jobType: draft.jobType,
      title: draft.title,
      description: draft.description,
      payload: draft.payload,
      scheduleKind: draft.scheduleKind,
      intervalMinutes: draft.intervalMinutes,
      timeOfDay: draft.timeOfDay,
      dayOfWeek: draft.dayOfWeek,
      dayOfMonth: draft.dayOfMonth,
      timezone: draft.timezone,
      startAt: draft.startAt,
      endAt: draft.endAt,
      missedPolicy: draft.missedPolicy,
      approvalRequired: draft.approvalRequired,
    });
  }

  async function action(
    schedule: JobSchedule,
    actionName: 'pause' | 'resume' | 'cancel',
  ): Promise<void> {
    setBusy(`${schedule.id}:${actionName}`);
    try {
      await api.post(`/api/schedules/${schedule.id}/actions`, { action: actionName });
      await load();
      if (expanded?.id === schedule.id) await openSchedule(schedule.id);
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The schedule action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function openSchedule(id: string): Promise<void> {
    try {
      const result = await api.get<ScheduleResponse>(`/api/schedules/${id}`);
      setExpanded(result.schedule);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Schedule history could not be loaded.',
      );
    }
  }

  return (
    <div className="ae-schedules">
      <form className="ae-card ae-schedule-form" onSubmit={(event) => void submit(event)}>
        <h2 className="ae-card__title">Create a schedule</h2>
        <p className="ae-card__body">
          A saved schedule is not an executed job. Each occurrence becomes a durable job when its
          time arrives or the next tick catches it up.
        </p>
        <div className="ae-form__grid">
          <label className="ae-field">
            <span>Job type</span>
            <select value={jobType} onChange={(event) => setJobType(event.target.value)}>
              {runnable.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field ae-field--grow">
            <span>Title</span>
            <input
              value={title}
              maxLength={140}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </label>
          <label className="ae-field">
            <span>Frequency</span>
            <select
              value={scheduleKind}
              onChange={(event) => setScheduleKind(event.target.value as ScheduleKind)}
            >
              {(['once', 'hourly', 'daily', 'weekly', 'monthly', 'interval'] as ScheduleKind[]).map(
                (kind) => (
                  <option key={kind} value={kind}>
                    {label(kind)}
                  </option>
                ),
              )}
            </select>
          </label>
          {scheduleKind === 'interval' ? (
            <label className="ae-field">
              <span>Interval (minutes)</span>
              <input
                type="number"
                min={1}
                max={43200}
                value={intervalMinutes}
                onChange={(event) => setIntervalMinutes(Number(event.target.value))}
              />
            </label>
          ) : null}
          {['daily', 'weekly', 'monthly'].includes(scheduleKind) ? (
            <label className="ae-field">
              <span>Time (HH:MM)</span>
              <input
                type="time"
                value={timeOfDay}
                onChange={(event) => setTimeOfDay(event.target.value)}
                required
              />
            </label>
          ) : null}
          {scheduleKind === 'weekly' ? (
            <label className="ae-field">
              <span>Weekday</span>
              <select
                value={dayOfWeek}
                onChange={(event) => setDayOfWeek(Number(event.target.value))}
              >
                {WEEKDAYS.map((day, index) => (
                  <option key={day} value={index}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {scheduleKind === 'monthly' ? (
            <label className="ae-field">
              <span>Day of month</span>
              <input
                type="number"
                min={1}
                max={31}
                value={dayOfMonth}
                onChange={(event) => setDayOfMonth(Number(event.target.value))}
              />
            </label>
          ) : null}
          <label className="ae-field">
            <span>IANA time zone</span>
            <input
              value={timezone}
              placeholder="Owner default"
              onChange={(event) => setTimezone(event.target.value)}
            />
          </label>
          <label className="ae-field">
            <span>Start (optional)</span>
            <input
              type="datetime-local"
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
              required={scheduleKind === 'once'}
            />
          </label>
          <label className="ae-field">
            <span>End (optional)</span>
            <input
              type="datetime-local"
              value={endAt}
              onChange={(event) => setEndAt(event.target.value)}
            />
          </label>
          <label className="ae-field">
            <span>If a run is missed</span>
            <select
              value={missedPolicy}
              onChange={(event) => setMissedPolicy(event.target.value as typeof missedPolicy)}
            >
              <option value="run_once">Run one catch-up</option>
              <option value="skip">Skip it</option>
              <option value="fail">Pause the schedule</option>
            </select>
          </label>
        </div>

        {jobType === 'reminder.deliver' ? (
          <label className="ae-field">
            <span>Reminder message</span>
            <textarea
              value={reminderMessage}
              rows={3}
              maxLength={2000}
              onChange={(event) => setReminderMessage(event.target.value)}
              required
            />
          </label>
        ) : null}
        {jobType === 'research.execute' || jobType === 'research.continue' ? (
          <label className="ae-field">
            <span>Research id</span>
            <input
              value={researchId}
              onChange={(event) => setResearchId(event.target.value)}
              required
            />
          </label>
        ) : null}
        {jobType === 'automation.owner_approved' ? (
          <div className="ae-form__grid">
            <label className="ae-field">
              <span>Action title</span>
              <input
                value={actionTitle}
                onChange={(event) => setActionTitle(event.target.value)}
                required
              />
            </label>
            <label className="ae-field ae-field--grow">
              <span>Action summary</span>
              <input
                value={actionSummary}
                onChange={(event) => setActionSummary(event.target.value)}
                required
              />
            </label>
          </div>
        ) : null}

        {selectedType ? (
          <p className="ae-fineprint">
            {selectedType.description}
            {selectedType.approvalPolicy === 'required'
              ? ' Each execution requires explicit owner approval.'
              : ' No approval is required.'}
          </p>
        ) : null}
        {error ? (
          <p className="ae-form__error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="ae-fineprint" role="status">
            {notice}
          </p>
        ) : null}
        <div className="ae-inline">
          <button
            type="submit"
            className="ae-button ae-button--primary"
            disabled={busy === 'create'}
          >
            {busy === 'create' ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      </form>

      <div className="ae-card ae-intent">
        <h2 className="ae-card__title">Describe it naturally</h2>
        <p className="ae-card__body">
          A E will show exactly what it understood and ask for a missing date or time instead of
          inventing one.
        </p>
        <label className="ae-field">
          <span>Schedule description</span>
          <input
            value={intentText}
            placeholder="Remind me every Monday at 09:00 to review CARAVAN"
            onChange={(event) => setIntentText(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="ae-button ae-button--quiet"
          onClick={() => void interpret()}
          disabled={intentBusy || !intentText.trim()}
        >
          {intentBusy ? 'Interpreting…' : 'Interpret'}
        </button>
        {intent && !intent.ok ? (
          <p className="ae-form__error" role="alert">
            {intent.clarification}
          </p>
        ) : null}
        {intent?.draft ? (
          <div className="ae-intent__preview">
            <p className="ae-card__body">{intent.draft.explanation}</p>
            <p className="ae-fineprint">Capabilities: {intent.draft.capabilities.join(', ')}</p>
            <button
              type="button"
              className="ae-button ae-button--primary"
              onClick={() => void createFromIntent(intent.draft!)}
              disabled={busy === 'create'}
            >
              Confirm and create schedule
            </button>
          </div>
        ) : null}
      </div>

      <div className="ae-schedules__list">
        {schedules.length ? (
          schedules.map((schedule) => (
            <article className="ae-card ae-schedule" key={schedule.id}>
              <div className="ae-schedule__head">
                <div>
                  <h3 className="ae-card__title">{schedule.title}</h3>
                  <p className="ae-fineprint">{scheduleSummary(schedule)}</p>
                </div>
                <StatusPill tone={scheduleTone(schedule)}>{label(schedule.status)}</StatusPill>
              </div>
              <dl className="ae-job__facts">
                <div>
                  <dt>Next run</dt>
                  <dd>{formatDateTime(schedule.nextRunAt)}</dd>
                </div>
                <div>
                  <dt>Last run</dt>
                  <dd>{formatDateTime(schedule.lastRunAt)}</dd>
                </div>
                <div>
                  <dt>Missed policy</dt>
                  <dd>{label(schedule.missedPolicy)}</dd>
                </div>
                <div>
                  <dt>Approval</dt>
                  <dd>{schedule.approvalRequired ? 'Each run' : 'Not required'}</dd>
                </div>
              </dl>
              {schedule.lastErrorDetail ? (
                <p className="ae-job__error">{schedule.lastErrorDetail}</p>
              ) : null}
              <div className="ae-inline">
                {schedule.status === 'active' ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(schedule, 'pause')}
                    disabled={busy === `${schedule.id}:pause`}
                  >
                    Pause
                  </button>
                ) : null}
                {schedule.status === 'paused' || schedule.status === 'error' ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(schedule, 'resume')}
                    disabled={busy === `${schedule.id}:resume`}
                  >
                    Resume
                  </button>
                ) : null}
                {schedule.status !== 'cancelled' ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(schedule, 'cancel')}
                    disabled={busy === `${schedule.id}:cancel`}
                  >
                    Cancel
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ae-button ae-button--quiet"
                  onClick={() => void openSchedule(schedule.id)}
                >
                  History
                </button>
              </div>
              {expanded?.id === schedule.id ? (
                <div className="ae-job__detail">
                  <h4 className="ae-card__title">Execution records</h4>
                  {expanded.runs.length ? (
                    expanded.runs.map((run) => (
                      <div className="ae-job__event" key={run.id}>
                        <span>{formatDateTime(run.scheduledFor)}</span>
                        <span>
                          {label(run.status)}
                          {run.jobId ? ` · job ${run.jobId.slice(0, 8)}` : ''}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="ae-fineprint">No runs recorded yet.</p>
                  )}
                </div>
              ) : null}
            </article>
          ))
        ) : (
          <div className="ae-card">
            <h2 className="ae-card__title">No schedules saved</h2>
            <p className="ae-card__body">
              Saving a schedule does not execute it. The first execution appears in its history.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
