import { beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createSkillforgeService,
  createSqliteSkillforgeRepository,
  DRAFT_ONLY_SKILL_TYPES,
  executeSkillManifest,
  type SkillforgeService,
} from '@/lib/modules/skillforge';
import type { IntelligenceProvider, ProviderStatus } from '@/lib/modules/intelligence';
import type { NotificationService } from '@/lib/modules/notifications';
import type { ResearchService } from '@/lib/modules/research';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const owner = 'owner';

function providerStatus(usable = true): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: usable ? 'connected' : 'unconfigured',
    verified: usable,
    usable,
    detail: usable ? 'Gemini is verified.' : 'Gemini is not configured.',
    model: 'gemini-test',
    checkedAt: '2026-01-01T00:00:00.000Z',
    lastVerifiedAt: usable ? '2026-01-01T00:00:00.000Z' : null,
    lastFailure: null,
  };
}

function provider(usable = true, text = 'Grounded answer'): IntelligenceProvider {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    status: () => Promise.resolve(providerStatus(usable)),
    verify: () => Promise.resolve({ status: providerStatus(usable), latencyMs: 1 }),
    generate: () =>
      Promise.resolve({
        text,
        provider: 'gemini',
        model: 'gemini-test',
        usage: null,
        finishReason: 'STOP',
      }),
    stream() {
      throw new Error('stream is not used by the service tests.');
    },
  } as unknown as IntelligenceProvider;
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    id: 'skill.research.official-docs',
    name: 'Official documentation research',
    description: 'Researches official documentation and returns a bounded answer.',
    purpose: 'Produce a reusable, read-only research answer from an owner-provided topic.',
    category: 'research' as const,
    type: 'instruction' as const,
    permissions: ['read_only_research' as const],
    inputSchema: {
      type: 'object' as const,
      properties: { topic: { type: 'string' as const, description: 'Topic' } },
      required: ['topic'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object' as const,
      properties: { text: { type: 'string' as const, description: 'Answer' } },
      required: ['text'],
      additionalProperties: false,
    },
    instructions: 'Answer using only documented facts and state uncertainty.',
    execution: { timeoutMs: 30_000, maxRunsPerHour: 5 },
    ...overrides,
  };
}

describe('Skillforge service', () => {
  let service: SkillforgeService;

  beforeEach(() => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    service = createSkillforgeService({
      repository: createSqliteSkillforgeRepository({ db }),
      provider: provider(),
      research: {
        create: () =>
          Promise.resolve({
            id: 'research-1',
            objective: 'Research objective',
            status: 'started',
          }),
        get: () =>
          Promise.resolve({
            objective: 'Research objective',
            latestReport: {
              markdown: 'Bounded research report.',
              limitations: ['Limited to public documentation.'],
            },
            limitations: ['Limited to public documentation.'],
            sources: [],
          }),
      } as unknown as Pick<ResearchService, 'create' | 'get' | 'run'>,
      notifications: { create: () => Promise.resolve({}) } as unknown as NotificationService,
      bus: { publish: () => Promise.resolve() } as unknown as WaterflowBus,
      audit: () => Promise.resolve(),
      env: { A_E_SKILLFORGE_VALIDATION_TTL_DAYS: '30' } as unknown as NodeJS.ProcessEnv,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  it('creates, validates, activates and executes an instruction through exact gates', async () => {
    const created = await service.createDraft(owner, input());
    expect(created.lifecycleStatus).toBe('draft');
    expect(created.activeVersion).toBeNull();
    expect(created.permissions).toEqual(['read_only_research']);

    const validation = await service.validate(owner, created.id);
    expect(validation.status).toBe('passed');
    expect(validation.activatable).toBe(true);
    expect(validation.validationHash).toMatch(/^[a-f0-9]{64}$/);

    const awaiting = await service.get(owner, created.id);
    expect(awaiting?.lifecycleStatus).toBe('awaiting_approval');
    expect(awaiting?.activeVersion).toBeNull();

    const activated = await service.activateVersion(owner, created.id, 1, 'job-approval-1');
    expect(activated.lifecycleStatus).toBe('active');
    expect(activated.activeVersion).toBe(1);
    expect(activated.runnable).toBe(true);

    const run = await service.executeRun(
      owner,
      created.id,
      1,
      { topic: 'Gemini models' },
      {
        jobId: 'job-run-1',
      },
    );
    expect(run.output).toEqual({ text: 'Grounded answer' });
    const detail = await service.get(owner, created.id);
    expect(detail?.runs[0]?.status).toBe('completed');
    expect(detail?.runs[0]?.jobId).toBe('job-run-1');
  });

  it('rejects output that does not match the declared schema', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    const strict = createSkillforgeService({
      repository: createSqliteSkillforgeRepository({ db }),
      provider: provider(),
      notifications: { create: () => Promise.resolve({}) } as unknown as NotificationService,
      bus: { publish: () => Promise.resolve() } as unknown as WaterflowBus,
      audit: () => Promise.resolve(),
      env: {} as NodeJS.ProcessEnv,
    });
    const created = await strict.createDraft(
      owner,
      input({
        id: 'skill.research.strict-output',
        name: 'Strict output research',
        outputSchema: {
          type: 'object',
          properties: { answer: { type: 'string' } },
          required: ['answer'],
          additionalProperties: false,
        },
      }),
    );
    await strict.validate(owner, created.id);
    await strict.activateVersion(owner, created.id, 1, 'job-1');
    await expect(
      strict.executeRun(owner, created.id, 1, { topic: 'anything' }),
    ).rejects.toMatchObject({ code: 'validation_error' });
    const detail = await strict.get(owner, created.id);
    expect(detail?.runs[0]?.status).toBe('failed');
    expect(detail?.runs[0]?.errorCode).toBe('validation_error');
  });

  it('reports missing required capabilities and blocks activation', async () => {
    const created = await service.createDraft(
      owner,
      input({
        id: 'skill.research.missing-capability',
        name: 'Missing capability research',
        requiredCapabilities: ['capability.that.does.not.exist'],
      }),
    );
    const validation = await service.validate(owner, created.id);
    expect(validation.status).toBe('failed');
    expect(validation.errors.join(' ')).toContain('not registered');
    expect(validation.activatable).toBe(false);
    await expect(service.activateVersion(owner, created.id, 1, null)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('keeps generated-code skills draft-only', async () => {
    const created = await service.createDraft(
      owner,
      input({
        id: 'skill.code.generated',
        name: 'Generated code skill',
        type: 'code',
        permissions: ['code_execution'],
        source: { kind: 'inline', content: 'export const answer = 42;' },
      }),
    );
    const validation = await service.validate(owner, created.id);
    expect(validation.status).toBe('draft_only');
    expect(validation.activatable).toBe(false);
    await expect(service.activateVersion(owner, created.id, 1, null)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('refuses every draft-only type at the runtime boundary', async () => {
    for (const type of DRAFT_ONLY_SKILL_TYPES) {
      const created = await service.createDraft(
        owner,
        input({
          id: `skill.test.${type.replaceAll('_', '-')}`,
          name: `Draft-only ${type} boundary`,
          type,
          ...(type === 'code'
            ? { source: { kind: 'inline' as const, content: 'const x = 1;' } }
            : {}),
        }),
      );
      const manifest = created.versions[0]!.manifest;
      await expect(
        executeSkillManifest({
          ownerId: owner,
          manifest,
          payload: {},
          dependencies: {
            provider: provider(),
            research: {
              create: () => Promise.reject(new Error('Research must not run.')),
              get: () => Promise.reject(new Error('Research must not run.')),
              run: () => Promise.reject(new Error('Research must not run.')),
            },
          },
        }),
      ).rejects.toThrow(/draft-only and cannot execute/);
    }
  });

  it('starts research only from a draft revision and records the research id', async () => {
    const created = await service.createDraft(owner, input());
    const result = await service.startResearch(owner, created.id, 'Research official limits');
    expect(result.researchId).toBe('research-1');
    const detail = await service.get(owner, created.id);
    expect(detail?.lifecycleStatus).toBe('researching');
    expect(detail?.research[0]?.researchId).toBe('research-1');
    expect(detail?.versions[0]?.status).toBe('researching');
  });

  it('invalidates validation when a draft revision changes', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    const updated = await service.updateDraft(owner, created.id, {
      description: 'Updated bounded description for the revised draft.',
    });
    expect(updated.versions[0]?.version).toBe(2);
    expect(updated.versions[0]?.validation).toBeNull();
    expect(updated.lifecycleStatus).toBe('draft');

    await service.validate(owner, created.id, 2);
    const active = await service.activateVersion(owner, created.id, 2, 'job-1');
    expect(active.lifecycleStatus).toBe('active');
    expect(active.activeVersion).toBe(2);

    const revised = await service.updateDraft(owner, created.id, {
      instructions: 'A revised instruction that needs fresh validation and approval.',
    });
    expect(revised.latestVersion).toBe(3);
    expect(revised.versions[0]?.status).toBe('draft');
    expect(revised.activeVersion).toBe(2);
    expect(revised.lifecycleStatus).toBe('active');

    const nextValidation = await service.validate(owner, created.id, 3);
    expect(nextValidation.status).toBe('passed');
    const stillActive = await service.get(owner, created.id);
    expect(stillActive?.lifecycleStatus).toBe('active');
    expect(stillActive?.activeVersion).toBe(2);
    expect(stillActive?.runnable).toBe(true);
    expect(stillActive?.versions[0]?.status).toBe('awaiting_approval');
  });

  it('requires fresh validation after suspension', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    await service.activateVersion(owner, created.id, 1, 'job-1');
    await service.suspend(owner, created.id, 'Owner paused this capability.');

    await expect(service.activateVersion(owner, created.id, 1, 'job-2')).rejects.toMatchObject({
      code: 'conflict',
    });

    const revalidated = await service.validate(owner, created.id);
    expect(revalidated.status).toBe('passed');
    const active = await service.activateVersion(owner, created.id, 1, 'job-3');
    expect(active.lifecycleStatus).toBe('active');
    expect(active.activeVersion).toBe(1);
  });

  it('blocks a stale activation after permissions change in a newer version', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    const revised = await service.updateDraft(owner, created.id, {
      permissions: ['external_api'],
    });
    expect(revised.versions[0]?.version).toBe(2);
    expect(revised.versions[1]?.status).toBe('deprecated');
    expect(revised.versions[1]?.validation).not.toBeNull();

    await expect(
      service.activateVersion(owner, created.id, 1, 'stale-approval'),
    ).rejects.toMatchObject({ code: 'conflict' });
    const validation = await service.validate(owner, created.id, 2);
    expect(validation.status).toBe('draft_only');
    expect(validation.activatable).toBe(false);
    await expect(service.activateVersion(owner, created.id, 2, 'job-2')).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('records audit events without copying execution input into audit detail', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    const auditEvents: Array<{ eventType: string; outcome: string; metadata: unknown }> = [];
    const audited = createSkillforgeService({
      repository: createSqliteSkillforgeRepository({ db }),
      provider: provider(),
      notifications: { create: () => Promise.resolve({}) } as unknown as NotificationService,
      bus: { publish: () => Promise.resolve() } as unknown as WaterflowBus,
      audit: (eventType, outcome, metadata = {}) => {
        auditEvents.push({ eventType, outcome, metadata });
        return Promise.resolve();
      },
      env: {} as NodeJS.ProcessEnv,
    });
    const created = await audited.createDraft(owner, input());
    await audited.validate(owner, created.id);
    await audited.activateVersion(owner, created.id, 1, 'job-1');
    await audited.executeRun(owner, created.id, 1, { topic: 'private owner input' });

    expect(auditEvents.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        'skillforge.draft.created',
        'skillforge.validation.completed',
        'skillforge.activated',
        'skillforge.execution.completed',
      ]),
    );
    expect(JSON.stringify(auditEvents)).not.toContain('private owner input');
  });

  it('rolls back only to a previously active version with current validation', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    await service.activateVersion(owner, created.id, 1, 'job-1');
    await service.updateDraft(owner, created.id, {
      instructions: 'A second active candidate with fresh validation and approval.',
    });
    await service.validate(owner, created.id, 2);
    await service.activateVersion(owner, created.id, 2, 'job-2');

    const rolledBack = await service.rollbackVersion(owner, created.id, 1, 'job-3');
    expect(rolledBack.activeVersion).toBe(1);
    expect(rolledBack.lifecycleStatus).toBe('active');
    expect(rolledBack.versions.find((version) => version.version === 2)?.status).toBe('deprecated');

    await service.updateDraft(owner, created.id, {
      description: 'A third draft that was never active and cannot be rolled back to.',
    });
    await service.validate(owner, created.id, 3);
    await expect(service.rollbackVersion(owner, created.id, 3, 'job-4')).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('expires validation evidence before activation', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    let clock = new Date('2026-01-01T00:00:00.000Z');
    const expiring = createSkillforgeService({
      repository: createSqliteSkillforgeRepository({ db }),
      provider: provider(),
      notifications: { create: () => Promise.resolve({}) } as unknown as NotificationService,
      bus: { publish: () => Promise.resolve() } as unknown as WaterflowBus,
      audit: () => Promise.resolve(),
      env: { A_E_SKILLFORGE_VALIDATION_TTL_DAYS: '1' } as unknown as NodeJS.ProcessEnv,
      now: () => clock,
    });
    const created = await expiring.createDraft(owner, input());
    const validation = await expiring.validate(owner, created.id);
    expect(validation.expiresAt).toBe('2026-01-02T00:00:00.000Z');

    clock = new Date('2026-01-03T00:00:00.000Z');
    await expect(expiring.activateVersion(owner, created.id, 1, 'job-1')).rejects.toMatchObject({
      code: 'conflict',
    });
    const detail = await expiring.get(owner, created.id);
    expect(detail?.health).toBe('revalidation_required');
    expect(detail?.runnable).toBe(false);
  });

  it('reports active skills through the capability context', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    await service.activateVersion(owner, created.id, 1, 'job-1');
    const context = await service.capabilityContext(owner);
    expect(context.records).toHaveLength(1);
    expect(context.records[0]).toMatchObject({
      id: created.id,
      status: 'operational',
      runnable: true,
      version: 1,
    });
  });

  it('keeps the active version live while a newer revision is researched', async () => {
    const created = await service.createDraft(owner, input());
    await service.validate(owner, created.id);
    await service.activateVersion(owner, created.id, 1, 'job-1');
    await service.updateDraft(owner, created.id, {
      description: 'A revised draft that still needs bounded research evidence.',
    });

    const research = await service.startResearch(owner, created.id, 'Research the revised draft.');
    expect(research.researchId).toBe('research-1');

    const detail = await service.get(owner, created.id);
    expect(detail?.lifecycleStatus).toBe('active');
    expect(detail?.activeVersion).toBe(1);
    expect(detail?.runnable).toBe(true);
    expect(detail?.versions[0]?.status).toBe('researching');

    const imported = await service.importResearch(owner, created.id, research.researchId);
    expect(imported.lifecycleStatus).toBe('active');
    expect(imported.activeVersion).toBe(1);
    expect(imported.runnable).toBe(true);
    expect(imported.versions[0]?.status).toBe('draft');
    expect(imported.versions[0]?.manifest.provenance.origin).toBe('researched');
  });

  it('never reports an active provider-backed skill as runnable without Gemini', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    const offline = createSkillforgeService({
      repository: createSqliteSkillforgeRepository({ db }),
      provider: provider(false),
      notifications: { create: () => Promise.resolve({}) } as unknown as NotificationService,
      bus: { publish: () => Promise.resolve() } as unknown as WaterflowBus,
      audit: () => Promise.resolve(),
      env: {} as NodeJS.ProcessEnv,
    });
    const created = await offline.createDraft(owner, input());
    await offline.validate(owner, created.id);
    await offline.activateVersion(owner, created.id, 1, 'job-1');

    const detail = await offline.get(owner, created.id);
    expect(detail?.lifecycleStatus).toBe('active');
    expect(detail?.health).toBe('degraded');
    expect(detail?.runnable).toBe(false);

    const context = await offline.capabilityContext(owner);
    expect(context.records[0]?.status).toBe('unavailable');
    expect(context.records[0]?.runnable).toBe(false);

    await expect(
      offline.executeRun(owner, created.id, 1, { topic: 'anything' }),
    ).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('detects a capability gap without claiming an unconfigured provider', async () => {
    const report = await service.detectGaps(
      owner,
      'Generate an image from a prompt and save it to Google Drive',
      [
        {
          id: 'image.generate',
          name: 'Image generation',
          description: 'Generates an image.',
          status: 'unavailable',
          runnable: false,
          provider: 'gemini',
          requirements: ['Image-capable provider'],
          evidence: [],
          permission: 'member',
          module: 'intelligence',
          inputSchema: 'prompt',
          outputSchema: 'image',
          risk: 'medium',
          executionSupport: 'adapter',
          approvalPolicy: 'task',
          configuration: 'unconfigured',
          runtimeAvailability: 'blocked',
          limitations: ['Provider is unconfigured.'],
          verification: 'unit',
        },
      ],
    );
    expect(report.requirements.length).toBeGreaterThan(0);
    expect(report.blockingFactors.length).toBeGreaterThan(0);
    expect(report.canBridgeWithSkill).toBe(false);
  });
});
