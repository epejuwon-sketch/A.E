import type { StatusTone } from '@/components/ui/StatusPill';
import type { JobSchedule, JobStatus } from '@/lib/modules/jobs';
import type { NotificationCategory, NotificationPriority } from '@/lib/modules/notifications';

export function jobTone(status: JobStatus): StatusTone {
  if (status === 'completed') return 'positive';
  if (status === 'failed' || status === 'expired') return 'danger';
  if (status === 'running' || status === 'retry_waiting' || status === 'awaiting_approval')
    return 'warning';
  if (status === 'blocked' || status === 'cancelled') return 'neutral';
  return 'neutral';
}

export function priorityTone(priority: NotificationPriority): StatusTone {
  if (priority === 'critical' || priority === 'high') return 'danger';
  if (priority === 'normal') return 'warning';
  return 'neutral';
}

export function scheduleTone(schedule: JobSchedule): StatusTone {
  if (schedule.status === 'active') return 'positive';
  if (schedule.status === 'error') return 'danger';
  if (schedule.status === 'paused') return 'warning';
  return 'neutral';
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString();
}

export function label(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

export function scheduleSummary(schedule: JobSchedule): string {
  if (schedule.scheduleKind === 'once') return `Once at ${formatDateTime(schedule.startAt)}`;
  if (schedule.scheduleKind === 'hourly') return 'Every hour';
  if (schedule.scheduleKind === 'interval') return `Every ${schedule.intervalMinutes} minutes`;
  if (schedule.scheduleKind === 'daily')
    return `Daily at ${schedule.timeOfDay} (${schedule.timezone})`;
  if (schedule.scheduleKind === 'weekly') {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `Weekly on ${days[schedule.dayOfWeek ?? 0]} at ${schedule.timeOfDay} (${schedule.timezone})`;
  }
  return `Monthly on day ${schedule.dayOfMonth} at ${schedule.timeOfDay} (${schedule.timezone})`;
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  job: 'Jobs',
  schedule: 'Schedules',
  research: 'Research',
  google: 'Google',
  security: 'Security',
  account: 'Account',
  reminder: 'Reminders',
  briefing: 'Briefings',
  goal: 'Goals',
  project: 'Projects',
  system: 'System',
};
