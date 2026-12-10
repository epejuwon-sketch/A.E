import { createHash } from 'node:crypto';
import { z } from 'zod';

import {
  SKILL_CATEGORIES,
  SKILL_LIFECYCLE_STATUSES,
  SKILL_PERMISSIONS,
  SKILL_TYPES,
} from './catalog';
import type { SkillInputField, SkillIoSchema, SkillManifest, SkillValidationResult } from './types';

export const SKILL_ID_PATTERN = /^skill\.[a-z0-9][a-z0-9._-]{2,80}$/;

const fieldSchema: z.ZodType<SkillInputField> = z.lazy(() =>
  z.object({
    type: z.enum(['string', 'number', 'boolean', 'object', 'array']),
    description: z.string().trim().max(300).optional(),
    required: z.boolean().optional(),
    enum: z
      .array(z.union([z.string().max(200), z.number()]))
      .max(50)
      .optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    maxLength: z.number().int().min(1).max(20_000).optional(),
    items: fieldSchema.optional(),
    properties: z.record(z.string().min(1).max(80), fieldSchema).optional(),
    additionalProperties: z.boolean().optional(),
  }),
);

const ioPropertiesSchema = z.record(z.string().min(1).max(80), fieldSchema);

export const skillIoSchema = z
  .object({
    type: z.literal('object'),
    properties: ioPropertiesSchema,
    required: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
    additionalProperties: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    for (const key of value.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value.properties, key)) {
        context.addIssue({
          code: 'custom',
          message: `Required field ${key} is not declared in properties.`,
          path: ['required'],
        });
      }
    }
    if (Object.keys(value.properties).length > 40) {
      context.addIssue({
        code: 'custom',
        message: 'An I/O schema may declare at most 40 top-level fields.',
      });
    }
  });

export const workflowStepSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('template'), template: z.string().max(20_000) }),
  z.object({ type: z.literal('select'), fields: z.array(z.string().max(80)).min(1).max(20) }),
  z.object({
    type: z.literal('concat'),
    fields: z.array(z.string().max(80)).min(1).max(20),
    separator: z.string().max(40),
  }),
  z.object({ type: z.literal('static'), text: z.string().max(20_000) }),
]);

const executionSchema = z.object({
  instructions: z.string().max(20_000).optional(),
  steps: z.array(workflowStepSchema).max(20).optional(),
  timeoutMs: z.number().int().min(1_000).max(120_000),
  maxRetries: z.number().int().min(0).max(2),
  idempotent: z.boolean(),
  maxInputChars: z.number().int().min(1_000).max(100_000),
  maxOutputChars: z.number().int().min(1_000).max(100_000),
  maxRunsPerHour: z.number().int().min(1).max(100),
});

const provenanceSchema = z.object({
  origin: z.enum(['owner', 'generated', 'researched']),
  author: z.string().trim().min(1).max(120),
  researchId: z.uuid().nullable(),
  sourceUrls: z.array(z.url().max(2_000)).max(30),
  assumptions: z.array(z.string().trim().max(1_000)).max(30),
  generatedAt: z.iso.datetime().nullable(),
});

const sourceSchema = z.object({
  kind: z.enum(['none', 'inline']),
  content: z.string().max(50_000),
});

const testCoverageSchema = z.object({
  manifest: z.boolean(),
  schema: z.boolean(),
  dependencies: z.boolean(),
  permissions: z.boolean(),
  static: z.boolean(),
  contract: z.boolean(),
  mockedProvider: z.boolean(),
  regression: z.boolean(),
});

export const skillManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().trim().regex(SKILL_ID_PATTERN),
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().min(10).max(2_000),
    purpose: z.string().trim().min(10).max(2_000),
    version: z.number().int().min(1).max(100_000),
    category: z.enum(SKILL_CATEGORIES),
    type: z.enum(SKILL_TYPES),
    requiredCapabilities: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9._-]{2,120}$/),
      )
      .max(30),
    requiredIntegrations: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9._-]{2,120}$/),
      )
      .max(20),
    inputSchema: skillIoSchema,
    outputSchema: skillIoSchema,
    permissions: z.array(z.enum(SKILL_PERMISSIONS)).min(1).max(10),
    dependencies: z
      .array(
        z.object({
          skillId: z.string().trim().regex(SKILL_ID_PATTERN),
          minVersion: z.number().int().min(1).max(100_000).optional(),
        }),
      )
      .max(10),
    execution: executionSchema,
    validationRequirements: z.array(z.string().trim().max(200)).max(20),
    testCoverage: testCoverageSchema,
    provenance: provenanceSchema,
    source: sourceSchema,
    lifecycleStatus: z.enum(SKILL_LIFECYCLE_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((manifest, context) => {
    const add = (message: string, path: (string | number)[] = []) =>
      context.addIssue({ code: 'custom', message, path });

    if (manifest.dependencies.some((dependency) => dependency.skillId === manifest.id)) {
      add('A skill cannot depend on itself.', ['dependencies']);
    }

    if (manifest.type === 'instruction' || manifest.type === 'document') {
      if (!manifest.execution.instructions || manifest.execution.instructions.trim().length < 20) {
        add('Instruction and document skills require bounded execution instructions.', [
          'execution',
          'instructions',
        ]);
      }
      if (manifest.execution.steps?.length) {
        add('Instruction skills cannot declare workflow steps.', ['execution', 'steps']);
      }
    }

    if (manifest.type === 'workflow' || manifest.type === 'data_transform') {
      if (!manifest.execution.steps?.length) {
        add('Workflow and data-transform skills require at least one bounded step.', [
          'execution',
          'steps',
        ]);
      }
      if (manifest.execution.instructions) {
        add('Deterministic skills cannot declare model instructions.', [
          'execution',
          'instructions',
        ]);
      }
    }

    if (manifest.type === 'research' && manifest.execution.steps?.length) {
      add('Research skills delegate to the research service and cannot declare steps.', [
        'execution',
        'steps',
      ]);
    }

    if (manifest.type === 'code' && manifest.source.kind !== 'inline') {
      add('Code drafts require an inline source snapshot.', ['source']);
    }

    if (manifest.source.kind === 'none' && manifest.source.content.trim().length > 0) {
      add('An empty source declaration cannot include content.', ['source']);
    }
  });

export function parseSkillManifest(value: unknown): SkillManifest {
  return skillManifestSchema.parse(value);
}

export function safeParseSkillManifest(
  value: unknown,
): { success: true; data: SkillManifest } | { success: false; errors: string[] } {
  const parsed = skillManifestSchema.safeParse(value);
  if (parsed.success) return { success: true, data: parsed.data };
  return {
    success: false,
    errors: parsed.error.issues.map((issue) =>
      issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
    ),
  };
}

function canonicalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalise);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalise(entry)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalise(value));
}

export function manifestContent(
  manifest: SkillManifest,
): Omit<SkillManifest, 'lifecycleStatus' | 'createdAt' | 'updatedAt'> {
  const {
    lifecycleStatus: _lifecycleStatus,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...content
  } = manifest;
  return content;
}

export function manifestHash(manifest: SkillManifest): string {
  return createHash('sha256')
    .update(canonicalJson(manifestContent(manifest)))
    .digest('hex');
}

export function validationHash(result: Omit<SkillValidationResult, 'validationHash'>): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        status: result.status,
        validatedAt: result.validatedAt,
        expiresAt: result.expiresAt,
        manifestHash: result.manifestHash,
        checks: result.checks,
        errors: result.errors,
        warnings: result.warnings,
        activatable: result.activatable,
      }),
    )
    .digest('hex');
}

export function schemaFieldCount(schema: SkillIoSchema): number {
  let count = 0;
  const walk = (fields: Record<string, SkillInputField>) => {
    for (const field of Object.values(fields)) {
      count += 1;
      if (field.type === 'object' && field.properties) walk(field.properties);
    }
  };
  walk(schema.properties);
  return count;
}

function checkType(field: SkillInputField, value: unknown): boolean {
  if (field.type === 'string') return typeof value === 'string';
  if (field.type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'array') return Array.isArray(value);
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateValueAgainstSchema(
  schema: SkillIoSchema,
  value: unknown,
  path = 'value',
  depth = 0,
): string[] {
  if (depth > 6) return [`${path} exceeds the maximum schema depth.`];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [`${path} must be an object.`];
  }
  const input = value as Record<string, unknown>;
  const required = new Set([
    ...(schema.required ?? []),
    ...Object.entries(schema.properties)
      .filter(([, field]) => field.required)
      .map(([key]) => key),
  ]);
  const errors: string[] = [];
  for (const [key, field] of Object.entries(schema.properties)) {
    const present = Object.prototype.hasOwnProperty.call(input, key);
    if (!present) {
      if (required.has(key)) errors.push(`${path}.${key} is required.`);
      continue;
    }
    const entry = input[key];
    if (entry === null && !field.required) continue;
    if (!checkType(field, entry)) {
      errors.push(`${path}.${key} must be a ${field.type}.`);
      continue;
    }
    if (field.enum && !field.enum.includes(entry as string | number)) {
      errors.push(`${path}.${key} is not one of the allowed values.`);
    }
    if (typeof entry === 'string' && field.maxLength && entry.length > field.maxLength) {
      errors.push(`${path}.${key} exceeds ${field.maxLength} characters.`);
    }
    if (typeof entry === 'number') {
      if (field.minimum !== undefined && entry < field.minimum) {
        errors.push(`${path}.${key} is below the minimum.`);
      }
      if (field.maximum !== undefined && entry > field.maximum) {
        errors.push(`${path}.${key} is above the maximum.`);
      }
    }
    if (field.type === 'array' && Array.isArray(entry)) {
      if (entry.length > 50) errors.push(`${path}.${key} may contain at most 50 items.`);
      if (field.items) {
        entry.forEach((item, index) => {
          if (!checkType(field.items!, item)) {
            errors.push(`${path}.${key}[${index}] must be a ${field.items!.type}.`);
          }
        });
      }
    }
    if (field.type === 'object' && field.properties) {
      errors.push(
        ...validateValueAgainstSchema(
          {
            type: 'object',
            properties: field.properties,
            additionalProperties: field.additionalProperties,
          },
          entry,
          `${path}.${key}`,
          depth + 1,
        ),
      );
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(input)) {
      if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) {
        errors.push(`${path}.${key} is not allowed.`);
      }
    }
  }
  return errors;
}

export function truncateOutput(value: string, maxChars: number): string {
  const marker = '\n\n[output truncated]';
  if (value.length <= maxChars) return value;
  const budget = Math.max(0, maxChars - marker.length);
  return `${value.slice(0, budget)}${marker}`;
}
