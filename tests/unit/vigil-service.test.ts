import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseSync } from 'node:sqlite';

import { openDatabase, runMigrations } from '@/lib/db';
import { getEnvStatus } from '@/lib/platform/env';
import {
  createVigilRepository,
  createVigilService,
  type CreateIncidentRequest,
  type VigilRepository,
  type VigilService,
  type VigilSources,
} from '@/lib/modules/vigil';
import type { NotificationService } from '@/lib/modules/notifications';
import type { OwnerService } from '@/lib/modules/account';
import type { CreateJobInput, JobRecord } from '@/lib/modules/jobs/types';
import type { WaterflowBus } from '@/lib/modules/waterflow';
import { defaultSourceBundle } from './support/vigil-fixtures';

const OWNER = 'owner';
const NOW = new Date('2026-12-08T12:00:00.000Z');

interface Harness {
  db: DatabaseSync;
  repository: VigilRepository;
  service: VigilService;
  owner: Pick<
    OwnerService,
    'ensureProfile' | 'getProfile' | 'sessions' | 'activity' | 'recordEvent' | 'revokeSession'
  >;
  notify: ReturnType<typeof vi.fn>;
  queueJob: ReturnType<typeof vi.fn>;
  revokeSession: ReturnType<typeof vi.fn>;
  sources: VigilSources;
}

function createHarness(
  overrides: {
    source?: Partial<VigilSources>;
    queueJob?: (input: CreateJobInput) => Promise<{ job: JobRecord; deduplicated: boolean }>;
    dependencyRunner?: () => Promise<{
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
    }>;
    now?: () => Date;
  } = {},
): Harness {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const repository = createVigilRepository({ db });
  const notify = vi.fn().mockResolvedValue({});
  const revokeSession = vi.fn().mockResolvedValue(true);
  const sources: VigilSources = { ...defaultSourceBundle(), ...overrides.source };
  const queueJob = vi.fn(
    overrides.queueJob ??
      (() =>
        Promise.resolve({
          job: { id: 'job-vigil-1' } as JobRecord,
          deduplicated: false,
        })),
  );
  const owner = {
    ensureProfile: vi.fn().mockResolvedValue(null),
    getProfile: vi.fn().mockResolvedValue(null),
    sessions: vi.fn().mockResolvedValue([]),
    activity: vi.fn().mockResolvedValue([]),
    recordEvent: vi.fn().mockResolvedValue(undefined),
    revokeSession,
  };
  const service = createVigilService({
    repository,
    owner,
    notifications: { create: notify } as unknown as Pick<NotificationService, 'create'>,
    bus: {
      publish: vi.fn().mockResolvedValue(undefined),
    } as unknown as Pick<WaterflowBus, 'publish'>,
    queueJob,
    env: getEnvStatus(),
    now: overrides.now ?? (() => new Date(NOW)),
    sourceLoader: () => Promise.resolve(sources),
    dependencyRunner: overrides.dependencyRunner,
  });
  return { db, repository, service, owner, notify, queueJob, revokeSession, sources };
}

function seedAuditEvent(
  db: DatabaseSync,
  input: {
    id: string;
    eventType: string;
    outcome: string;
    createdAt: string;
    metadata?: Record<string, unknown>;
  },
): void {
  db.prepare(
    `INSERT INTO account_events
       (id, owner_id, event_type, outcome, request_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    OWNER,
    input.eventType,
    input.outcome,
    null,
    JSON.stringify(input.metadata ?? {}),
    input.createdAt,
  );
}

function seedFailedLogins(db: DatabaseSync, count = 5): void {
  for (let index = 0; index < count; index += 1) {
    seedAuditEvent(db, {
      id: `auth-failure-${index}`,
      eventType: 'account.login_failed',
      outcome: 'failure',
      createdAt: new Date(NOW.getTime() - (index + 1) * 60_000).toISOString(),
      metadata: { subject: 'anonymous', actor: 'anonymous' },
    });
  }
}

function manualIncident(overrides: Partial<CreateIncidentRequest> = {}): CreateIncidentRequest {
  return {
    title: 'Owner-reported security review',
    description: 'The owner observed an unexpected session and wants the evidence recorded.',
    severity: 'high',
    affectedResources: ['session'],
    ...overrides,
  };
}

function auditJson(
  vulnerabilities: Array<{
    name: string;
    severity: 'critical' | 'high' | 'moderate' | 'low';
    range: string;
  }>,
): string {
  const counts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, total: 0 };
  const records: Record<string, unknown> = {};
  for (const vulnerability of vulnerabilities) {
    counts[vulnerability.severity] += 1;
    counts.total += 1;
    records[vulnerability.name] = {
      name: vulnerability.name,
      severity: vulnerability.severity,
      isDirect: true,
      via: [{ title: 'Test advisory', url: 'https://example.com/advisory' }],
      range: vulnerability.range,
      fixAvailable: false,
    };
  }
  return JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities: records,
    metadata: {
      vulnerabilities: counts,
      dependencies: { total: 42 },
    },
  });
}

describe('VIGIL detection and incidents', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not alert on authentication failures outside the rule window', async () => {
    const harness = createHarness();
    for (let index = 0; index < 5; index += 1) {
      seedAuditEvent(harness.db, {
        id: `auth-old-${index}`,
        eventType: 'account.login_failed',
        outcome: 'failure',
        createdAt: new Date(NOW.getTime() - (20 + index * 5) * 60_000).toISOString(),
        metadata: { subject: 'anonymous', actor: 'anonymous' },
      });
    }

    const result = await harness.service.runScan(OWNER);

    expect(result.alertsCreated).toBe(0);
    expect(result.incidentsCreated).toBe(0);
    expect(harness.notify).not.toHaveBeenCalled();
  });

  it('detects repeated authentication failures with false-positive context and suppresses duplicates', async () => {
    const harness = createHarness();
    seedFailedLogins(harness.db, 5);

    const first = await harness.service.runScan(OWNER);

    expect(first.alertsCreated).toBe(1);
    expect(first.incidentsCreated).toBe(1);
    expect(first.rulesEvaluated).toBeGreaterThan(5);
    expect(harness.notify).toHaveBeenCalledTimes(1);
    const incidents = await harness.repository.listIncidents(OWNER, { limit: 20 });
    expect(incidents.total).toBe(1);
    const incident = incidents.items[0]!;
    expect(incident.detectionRuleId).toBe('AUTH-001');
    expect(incident.severity).toBe('high');
    expect(incident.description).toContain('not proof of malicious intent');
    expect(incident.recommendedContainment.length).toBeGreaterThanOrEqual(2);
    const anomalies = await harness.repository.listAnomalies(OWNER, { limit: 20 });
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]!.falsePositiveConsiderations).toContain('forgotten password');

    const second = await harness.service.runScan(OWNER);
    expect(second.alertsCreated).toBe(0);
    expect(second.alertsSuppressed).toBe(1);
    expect(second.incidentsCreated).toBe(0);
    const after = await harness.repository.listIncidents(OWNER, { limit: 20 });
    expect(after.total).toBe(1);
    expect(harness.notify).toHaveBeenCalledTimes(1);
  });

  it('supports manual incidents and requires evidence notes for false-positive closure', async () => {
    const harness = createHarness();
    const incident = await harness.service.createIncident(OWNER, manualIncident());

    await expect(
      harness.service.updateIncident(OWNER, incident.id, {
        status: 'false_positive',
      }),
    ).rejects.toThrow(/false-positive reason/i);

    const updated = await harness.service.updateIncident(OWNER, incident.id, {
      status: 'false_positive',
      falsePositiveReason: 'Owner confirmed the session belonged to a known device.',
      note: 'Checked against the device inventory.',
    });
    expect(updated.status).toBe('false_positive');
    const noted = await harness.service.updateIncident(OWNER, incident.id, {
      note: 'Reviewed the device inventory again.',
    });
    expect(noted.status).toBe('false_positive');
    const detail = await harness.service.incident(OWNER, incident.id);
    expect(detail?.timeline.some((entry) => entry.kind === 'updated')).toBe(true);
    expect(detail?.falsePositiveReason).toContain('known device');
    expect(detail?.timeline.some((entry) => entry.message.includes('device inventory again'))).toBe(
      true,
    );
  });

  it('requires explicit approval and completes a session response through the job contract', async () => {
    const harness = createHarness();
    const incident = await harness.service.createIncident(OWNER, manualIncident());

    const response = await harness.service.requestResponse(OWNER, incident.id, {
      action: 'revoke_session',
      targetId: 'session-other',
      actingSessionId: 'session-current',
      reason: 'Revoke an unfamiliar owner session.',
    });

    expect(harness.queueJob).toHaveBeenCalledTimes(1);
    const jobInput = harness.queueJob.mock.calls[0]![0] as CreateJobInput;
    expect(jobInput.approvalRequired).toBe(true);
    expect(jobInput.jobType).toBe('vigil.response.revoke_session');
    expect(jobInput.payload).toMatchObject({
      incidentId: incident.id,
      sessionId: 'session-other',
      actingSessionId: 'session-current',
      reason: 'Revoke an unfamiliar owner session.',
    });
    expect(response.status).toBe('requested');

    await expect(
      harness.service.executeApprovedResponse(OWNER, {
        jobId: response.jobId,
        jobType: 'vigil.response.revoke_session',
        payload: jobInput.payload,
        approvalRequired: true,
        approvalStatus: 'awaiting_approval',
      }),
    ).rejects.toThrow(/explicit owner approval/i);
    expect(harness.revokeSession).not.toHaveBeenCalled();

    const summary = await harness.service.executeApprovedResponse(OWNER, {
      jobId: response.jobId,
      jobType: 'vigil.response.revoke_session',
      payload: jobInput.payload,
      approvalRequired: true,
      approvalStatus: 'approved',
    });
    expect(summary).toContain('revoked');
    expect(harness.revokeSession).toHaveBeenCalledWith('session-other', 'session-current');
    const detail = await harness.service.incident(OWNER, incident.id);
    expect(detail?.status).toBe('contained');
    expect(detail?.responses[0]?.status).toBe('completed');

    await expect(
      harness.service.executeApprovedResponse(OWNER, {
        jobId: response.jobId,
        jobType: 'vigil.response.revoke_session',
        payload: jobInput.payload,
        approvalRequired: true,
        approvalStatus: 'approved',
      }),
    ).rejects.toThrow(/already been handled/i);
    expect(harness.revokeSession).toHaveBeenCalledTimes(1);
  });

  it('rejects a mismatched approved target and records the response as failed', async () => {
    const harness = createHarness();
    const incident = await harness.service.createIncident(OWNER, manualIncident());
    const response = await harness.service.requestResponse(OWNER, incident.id, {
      action: 'revoke_session',
      targetId: 'session-other',
      actingSessionId: 'session-current',
      reason: 'Revoke an unfamiliar owner session.',
    });
    const jobInput = harness.queueJob.mock.calls[0]![0] as CreateJobInput;

    await expect(
      harness.service.executeApprovedResponse(OWNER, {
        jobId: response.jobId,
        jobType: 'vigil.response.revoke_session',
        payload: { ...jobInput.payload, sessionId: 'session-tampered' },
        approvalRequired: true,
        approvalStatus: 'approved',
      }),
    ).rejects.toThrow(/no longer matches/i);
    expect(harness.revokeSession).not.toHaveBeenCalled();
    const detail = await harness.service.incident(OWNER, incident.id);
    expect(detail?.responses[0]?.status).toBe('failed');
    expect(detail?.timeline.some((entry) => entry.kind === 'response.failed')).toBe(true);

    await expect(
      harness.service.executeApprovedResponse(OWNER, {
        jobId: response.jobId,
        jobType: 'vigil.response.revoke_session',
        payload: jobInput.payload,
        approvalRequired: true,
        approvalStatus: 'approved',
      }),
    ).rejects.toThrow(/already been handled/i);
    expect(harness.revokeSession).not.toHaveBeenCalled();
  });

  it('reopens a resolved incident when a new anomaly window fires', async () => {
    let clock = new Date(NOW);
    const harness = createHarness({ now: () => new Date(clock) });
    seedFailedLogins(harness.db, 5);
    const first = await harness.service.runScan(OWNER);
    expect(first.incidentsCreated).toBe(1);
    const initial = (await harness.repository.listIncidents(OWNER, { limit: 20 })).items[0]!;
    await harness.service.updateIncident(OWNER, initial.id, {
      status: 'resolved',
      resolutionSummary: 'The owner reviewed the failures and rotated the credential.',
    });

    clock = new Date(NOW.getTime() + 2 * 60 * 60_000);
    for (let index = 0; index < 5; index += 1) {
      seedAuditEvent(harness.db, {
        id: `auth-reopened-${index}`,
        eventType: 'account.login_failed',
        outcome: 'failure',
        createdAt: new Date(clock.getTime() - (index + 1) * 60_000).toISOString(),
        metadata: { subject: 'anonymous', actor: 'anonymous' },
      });
    }

    const second = await harness.service.runScan(OWNER);
    expect(second.alertsCreated).toBe(1);
    expect(second.incidentsCreated).toBe(0);
    expect(second.incidentsGrouped).toBe(1);
    const reopened = await harness.service.incident(OWNER, initial.id);
    expect(reopened?.status).toBe('reopened');
    expect(reopened?.timeline.some((entry) => entry.kind === 'reopened')).toBe(true);
    expect(harness.notify).toHaveBeenCalledTimes(2);
  });

  it('removes only unreferenced expired VIGIL evidence during retention cleanup', async () => {
    const harness = createHarness();
    const old = new Date('2024-01-01T00:00:00.000Z').toISOString();
    for (const id of ['old-keep', 'old-delete']) {
      seedAuditEvent(harness.db, {
        id,
        eventType: 'vigil.security.event',
        outcome: 'info',
        createdAt: old,
        metadata: {
          eventType: 'vigil.test.event',
          category: 'system',
          severity: 'info',
          sourceModule: 'vigil',
          outcome: 'info',
          resourceType: 'owner',
          resourceId: null,
          summary: 'Old VIGIL evidence.',
        },
      });
    }
    const incident = await harness.service.createIncident(
      OWNER,
      manualIncident({ sourceEventIds: ['audit:old-keep'] }),
    );

    const result = await harness.service.pruneRetention(
      OWNER,
      { eventRetentionDays: 1, anomalyRetentionDays: 1, dependencyRetentionDays: 1 },
      'job-retention',
    );

    expect(result.auditEventsOwnedByVigil).toBe(1);
    expect(result.deletedAuditEvents).toBe(1);
    const remaining = harness.db
      .prepare(`SELECT id FROM account_events WHERE owner_id = ? ORDER BY id`)
      .all(OWNER) as Array<{ id: string }>;
    expect(remaining.map((row) => row.id)).toContain('old-keep');
    expect(remaining.map((row) => row.id)).not.toContain('old-delete');
    const detail = await harness.service.incident(OWNER, incident.id);
    expect(detail?.sourceEventIds).toContain('audit:old-keep');
  });

  it('records new dependency vulnerabilities and groups repeat audits honestly', async () => {
    let auditCall = 0;
    const harness = createHarness({
      dependencyRunner: () => {
        auditCall += 1;
        return Promise.resolve({
          exitCode: 1,
          stdout:
            auditCall === 1
              ? auditJson([{ name: 'left-pad', severity: 'critical', range: '<1.3.0' }])
              : auditJson([
                  { name: 'left-pad', severity: 'critical', range: '<1.3.0' },
                  { name: 'tiny-package', severity: 'high', range: '<2.0.0' },
                ]),
          stderr: '',
          timedOut: false,
        });
      },
    });

    const first = await harness.service.scanDependencies(OWNER);
    expect(first.status).toBe('completed');
    expect(first.counts.critical).toBe(1);
    expect(first.newVulnerabilityKeys).toHaveLength(1);
    const firstIncidents = await harness.repository.listIncidents(OWNER, { limit: 20 });
    expect(firstIncidents.total).toBe(1);
    expect(firstIncidents.items[0]!.detectionRuleId).toBe('DEP-001');

    const second = await harness.service.scanDependencies(OWNER);
    expect(second.newVulnerabilityKeys).toHaveLength(1);
    expect(second.counts.high).toBe(1);
    const incidents = await harness.repository.listIncidents(OWNER, { limit: 20 });
    expect(incidents.total).toBe(1);
    expect(incidents.items[0]!.severity).toBe('critical');
    const anomalies = await harness.repository.listAnomalies(OWNER, { limit: 20 });
    expect(anomalies).toHaveLength(2);
  });
});

describe('VIGIL job registration', () => {
  it('registers every response job with exact approval and the VIGIL permission boundary', async () => {
    const { requireJobType } = await import('@/lib/modules/jobs/registry');
    for (const jobType of [
      'vigil.response.revoke_session',
      'vigil.response.suspend_skill',
      'vigil.response.pause_job',
      'vigil.response.disconnect_integration',
    ]) {
      const type = requireJobType(jobType);
      expect(type.approvalPolicy).toBe('required');
      expect(type.requiredPermissions).toContain('vigil.response');
      expect(type.runnable).toBe(true);
    }
    const retention = requireJobType('vigil.retention.prune');
    expect(retention.approvalPolicy).toBe('required');
    expect(
      retention.payloadSchema.safeParse({
        eventRetentionDays: 365,
        anomalyRetentionDays: 90,
        dependencyRetentionDays: 30,
      }).success,
    ).toBe(true);
  });
});
