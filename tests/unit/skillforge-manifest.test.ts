import { describe, expect, it } from 'vitest';

import {
  manifestHash,
  safeParseSkillManifest,
  truncateOutput,
  validateValueAgainstSchema,
} from '@/lib/modules/skillforge';
import { detectCapabilityGaps } from '@/lib/modules/skillforge/gap';
import type { SkillManifest } from '@/lib/modules/skillforge/types';

function manifest(overrides: Partial<SkillManifest> = {}): SkillManifest {
  return {
    schemaVersion: 1,
    id: 'skill.research.docs',
    name: 'Official docs research',
    description: 'Researches official documentation.',
    purpose: 'Return a bounded research answer with explicit uncertainty.',
    category: 'research',
    type: 'instruction',
    version: 1,
    lifecycleStatus: 'draft',
    permissions: ['read_only_research'],
    requiredCapabilities: [],
    requiredIntegrations: [],
    inputSchema: {
      type: 'object',
      properties: { topic: { type: 'string' } },
      required: ['topic'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    execution: {
      instructions: 'Answer with documented facts only.',
      timeoutMs: 30_000,
      maxRetries: 0,
      idempotent: true,
      maxInputChars: 20_000,
      maxOutputChars: 40_000,
      maxRunsPerHour: 20,
    },
    dependencies: [],
    validationRequirements: [],
    testCoverage: {
      manifest: false,
      schema: false,
      dependencies: false,
      permissions: false,
      static: false,
      contract: false,
      mockedProvider: false,
      regression: false,
    },
    source: { kind: 'none', content: '' },
    provenance: {
      origin: 'owner',
      author: 'owner',
      researchId: null,
      sourceUrls: [],
      assumptions: [],
      generatedAt: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Skillforge manifest validation', () => {
  it('accepts a bounded executable manifest', () => {
    const parsed = safeParseSkillManifest(manifest());
    expect(parsed.success).toBe(true);
  });

  it('rejects executable manifests without instructions', () => {
    const parsed = safeParseSkillManifest(
      manifest({
        execution: {
          ...manifest().execution,
          instructions: undefined,
          steps: undefined,
        },
      }),
    );
    expect(parsed.success).toBe(false);
  });

  it('rejects unsupported schema field types and unknown additional fields', () => {
    const parsed = safeParseSkillManifest(
      manifest({
        inputSchema: {
          type: 'object',
          properties: {
            topic: { type: 'date' as never },
          },
          required: ['topic'],
          additionalProperties: false,
        },
      }),
    );
    expect(parsed.success).toBe(false);
  });

  it('hashes content deterministically and changes on any edit', () => {
    const first = manifestHash(manifest());
    const second = manifestHash(manifest());
    const changed = manifestHash(manifest({ description: 'A changed description.' }));
    expect(first).toBe(second);
    expect(changed).not.toBe(first);
  });

  it('validates object required fields and extra properties', () => {
    expect(validateValueAgainstSchema(manifest().inputSchema, { topic: 'x' })).toEqual([]);
    expect(validateValueAgainstSchema(manifest().inputSchema, {})).not.toEqual([]);
    expect(
      validateValueAgainstSchema(manifest().inputSchema, { topic: 'x', extra: true }),
    ).not.toEqual([]);
  });

  it('truncates output with an explicit marker', () => {
    const value = truncateOutput('x'.repeat(100), 40);
    expect(value.length).toBeLessThanOrEqual(40);
    expect(value.endsWith('[output truncated]')).toBe(true);
  });
});

describe('Skillforge gap detection', () => {
  it('marks a missing research capability as bridgeable logic', () => {
    const report = detectCapabilityGaps({
      ownerId: 'owner',
      request: 'Research official Gemini API rate limits and cite the sources',
      capabilities: [],
      skills: [],
      now: () => '2026-01-01T00:00:00.000Z',
    });
    expect(report.requirements[0]?.domain).toBe('research');
    expect(report.requirements[0]?.status).toBe('missing');
    expect(report.canBridgeWithSkill).toBe(true);
  });

  it('blocks a Drive request when provider configuration is not present', () => {
    const report = detectCapabilityGaps({
      ownerId: 'owner',
      request: 'Upload this report to Google Drive',
      capabilities: [
        {
          id: 'google.drive.files.list',
          name: 'Drive listing',
          description: 'Lists Drive files.',
          status: 'unavailable',
          runnable: false,
          provider: 'google',
          requirements: ['Google OAuth'],
          evidence: [],
          permission: 'member',
          module: 'google-drive',
          inputSchema: 'query',
          outputSchema: 'files',
          risk: 'low',
          executionSupport: 'adapter',
          approvalPolicy: 'none',
          configuration: 'unconfigured',
          runtimeAvailability: 'blocked',
          limitations: ['Not connected.'],
          verification: 'unit',
        },
      ],
      skills: [],
      now: () => '2026-01-01T00:00:00.000Z',
    });
    expect(report.requirements.some((entry) => entry.domain === 'drive')).toBe(true);
    expect(report.blockingFactors.length).toBeGreaterThan(0);
    expect(report.canBridgeWithSkill).toBe(false);
  });

  it('does not recommend a skill for a request that is already runnable', () => {
    const report = detectCapabilityGaps({
      ownerId: 'owner',
      request: 'Investigate official evidence and cite sources',
      capabilities: [
        {
          id: 'research.plan',
          name: 'Research planning',
          description: 'Plans bounded research.',
          status: 'operational',
          runnable: true,
          provider: 'internal',
          requirements: [],
          evidence: [],
          permission: 'member',
          module: 'research',
          inputSchema: 'objective',
          outputSchema: 'plan',
          risk: 'low',
          executionSupport: 'adapter',
          approvalPolicy: 'none',
          configuration: 'not_required',
          runtimeAvailability: 'ready',
          limitations: [],
          verification: 'unit',
        },
      ],
      skills: [],
      now: () => '2026-01-01T00:00:00.000Z',
    });
    expect(report.requirements[0]?.status).toBe('runnable');
    expect(report.canBridgeWithSkill).toBe(false);
  });
});
