import { registerNotificationEventBridge } from '@/lib/modules/notifications';
import { logger } from '@/lib/platform/logger';

import { getJobService, type JobService } from './service';
import type { JobTickResult } from './types';

interface RuntimeState {
  state: 'disabled' | 'running' | 'stopping' | 'error';
  intervalMs: number;
  lastTickAt: string | null;
  lastError: string | null;
  lastResult: JobTickResult | null;
  timer: ReturnType<typeof setInterval> | null;
  inFlight: boolean;
  stop: (() => Promise<void>) | null;
}

const GLOBAL_KEY = '__aeBackgroundRuntime';
type RuntimeGlobal = typeof globalThis & { [GLOBAL_KEY]?: RuntimeState };

function intervalMs(): number {
  const parsed = Number(process.env.A_E_JOBS_TICK_MS ?? 15_000);
  if (!Number.isFinite(parsed)) return 15_000;
  return Math.min(300_000, Math.max(2_000, Math.round(parsed)));
}

function workerEnabled(): boolean {
  return process.env.A_E_JOBS_WORKER !== 'off';
}

export interface BackgroundRuntimeStatus {
  state: RuntimeState['state'];
  intervalMs: number;
  lastTickAt: string | null;
  lastError: string | null;
  inFlight: boolean;
  enabled: boolean;
}

export function getBackgroundRuntimeStatus(): BackgroundRuntimeStatus {
  const runtime = (globalThis as RuntimeGlobal)[GLOBAL_KEY];
  if (!runtime) {
    return {
      state: 'disabled',
      intervalMs: intervalMs(),
      lastTickAt: null,
      lastError: null,
      inFlight: false,
      enabled: false,
    };
  }
  return {
    state: runtime.state,
    intervalMs: runtime.intervalMs,
    lastTickAt: runtime.lastTickAt,
    lastError: runtime.lastError,
    inFlight: runtime.inFlight,
    enabled: runtime.state === 'running',
  };
}

async function runTick(runtime: RuntimeState, service: JobService): Promise<void> {
  if (runtime.inFlight || runtime.state !== 'running') return;
  runtime.inFlight = true;
  try {
    const result = await service.tick({ markRunning: true });
    runtime.lastTickAt = new Date().toISOString();
    runtime.lastResult = result;
    runtime.lastError = result.errors.length > 0 ? result.errors[0]! : null;
    if (result.jobsExecuted > 0 || result.jobsQueued > 0 || result.waterflowDelivered > 0) {
      logger.info('jobs.tick_completed', {
        jobsQueued: result.jobsQueued,
        jobsExecuted: result.jobsExecuted,
        jobsCompleted: result.jobsCompleted,
        jobsFailed: result.jobsFailed,
        jobsRetried: result.jobsRetried,
        waterflowDelivered: result.waterflowDelivered,
      });
    }
  } catch (error) {
    runtime.lastError = error instanceof Error ? error.message : 'Background tick failed.';
    logger.error('jobs.runtime_tick_failed', { error });
  } finally {
    runtime.inFlight = false;
  }
}

export function startBackgroundRuntime(): BackgroundRuntimeStatus {
  const existing = (globalThis as RuntimeGlobal)[GLOBAL_KEY];
  if (existing) return getBackgroundRuntimeStatus();
  const state: RuntimeState = {
    state: workerEnabled() ? 'running' : 'disabled',
    intervalMs: intervalMs(),
    lastTickAt: null,
    lastError: null,
    lastResult: null,
    timer: null,
    inFlight: false,
    stop: null,
  };
  (globalThis as RuntimeGlobal)[GLOBAL_KEY] = state;

  if (!workerEnabled()) {
    logger.info('jobs.worker_disabled', {
      detail: 'A_E_JOBS_WORKER=off. Scheduled jobs run only through an explicit tick endpoint.',
    });
    return getBackgroundRuntimeStatus();
  }

  registerNotificationEventBridge();
  const service = getJobService();
  logger.info('jobs.worker_started', { intervalMs: state.intervalMs });

  state.timer = setInterval(() => void runTick(state, service), state.intervalMs);
  state.timer.unref?.();
  void runTick(state, service);

  state.stop = async () => {
    state.state = 'stopping';
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    const deadline = Date.now() + 10_000;
    while (state.inFlight && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    state.state = 'disabled';
  };
  return getBackgroundRuntimeStatus();
}

export async function stopBackgroundRuntime(): Promise<void> {
  const runtime = (globalThis as RuntimeGlobal)[GLOBAL_KEY];
  if (!runtime) return;
  await runtime.stop?.();
  delete (globalThis as RuntimeGlobal)[GLOBAL_KEY];
}

/** Manual tick for tests, API routes and hosts without a continuous process. */
export async function runBackgroundTick(options: { now?: Date } = {}): Promise<JobTickResult> {
  return getJobService().tick({ now: options.now, markRunning: false });
}
