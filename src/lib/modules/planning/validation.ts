import { createHash } from 'node:crypto';
import { z } from 'zod';

import { ValidationError } from '@/lib/platform/errors';

import type { CapabilityDescriptor } from './capabilities';
import type { GeneratedPlan, GeneratedTask, TaskKind } from './types';
import { RISK_LEVELS, TASK_COMPLEXITIES } from './types';

const taskSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z][A-Za-z0-9_-]*$/),
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(1_200),
    dependsOn: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    capabilities: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
    inputs: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
    expectedOutputs: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
    preconditions: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
    risk: z.enum(RISK_LEVELS).default('low'),
    approvalRequired: z.boolean().default(false),
    optional: z.boolean().default(false),
    conditional: z.string().trim().max(300).nullable().default(null),
    estimatedComplexity: z.enum(TASK_COMPLEXITIES).default('medium'),
  })
  .strict();

export const generatedPlanSchema = z
  .object({
    intendedOutcome: z.string().trim().min(1).max(500),
    summary: z.string().trim().min(1).max(1_000),
    tasks: z.array(taskSchema).min(1).max(30),
  })
  .strict();

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeTask(task: GeneratedTask): GeneratedTask {
  return {
    ...task,
    key: normalizeKey(task.key),
    dependsOn: [...new Set(task.dependsOn.map(normalizeKey))],
    capabilities: [...new Set(task.capabilities.map((capability) => capability.trim()))],
  };
}

export function inferTaskKind(task: Pick<GeneratedTask, 'title' | 'description'>): TaskKind {
  const value = `${task.title} ${task.description}`.toLowerCase();
  if (/\b(approval|approve|authori[sz]e|consent)\b/.test(value)) return 'approval';
  if (/\b(research|investigate|gather|source|compare)\b/.test(value)) return 'research';
  if (/\b(verify|validate|review|check|test|audit)\b/.test(value)) return 'verification';
  if (/\b(draft|write|compose|prepare|document|report)\b/.test(value)) return 'draft';
  if (/\b(send|publish|buy|purchase|deploy|submit|delete|modify|create public)\b/.test(value)) {
    return 'action';
  }
  if (/\b(analy[sz]e|assess|evaluate|decide|plan)\b/.test(value)) return 'analysis';
  return 'other';
}

export interface ValidatePlanOptions {
  maxTasks: number;
  capabilities: readonly CapabilityDescriptor[];
}

export function validateGeneratedPlan(text: string, options: ValidatePlanOptions): GeneratedPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    throw new ValidationError('Gemini returned a plan that is not valid JSON.');
  }

  const result = generatedPlanSchema.safeParse(parsed);
  if (!result.success) {
    throw new ValidationError('Gemini returned a plan that failed schema validation.', {
      issues: result.error.issues.slice(0, 8).map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (result.data.tasks.length > options.maxTasks) {
    throw new ValidationError(`A plan may contain at most ${options.maxTasks} tasks.`);
  }

  const tasks = result.data.tasks.map(normalizeTask);
  const keys = new Set<string>();
  for (const task of tasks) {
    if (keys.has(task.key)) {
      throw new ValidationError(`The plan repeats task key “${task.key}”.`);
    }
    keys.add(task.key);
  }

  const knownCapabilities = new Set(options.capabilities.map((capability) => capability.id));
  for (const task of tasks) {
    for (const capability of task.capabilities) {
      if (!knownCapabilities.has(capability)) {
        throw new ValidationError(`The plan references an unregistered capability: ${capability}.`);
      }
    }
  }

  validateTaskGraph(tasks);

  if (tasks.every((task) => task.optional)) {
    throw new ValidationError('A plan must contain at least one required task.');
  }

  return {
    intendedOutcome: result.data.intendedOutcome,
    summary: result.data.summary,
    tasks,
  };
}

export function validateTaskGraph(
  tasks: readonly Pick<GeneratedTask, 'key' | 'dependsOn'>[],
): void {
  const keys = new Set<string>();
  for (const task of tasks) {
    if (keys.has(task.key)) {
      throw new ValidationError(`The plan repeats task key “${task.key}”.`);
    }
    keys.add(task.key);
  }

  const graph = new Map<string, string[]>();
  for (const task of tasks) {
    for (const dependency of task.dependsOn) {
      if (dependency === task.key) {
        throw new ValidationError(`Task “${task.key}” cannot depend on itself.`);
      }
      if (!keys.has(dependency)) {
        throw new ValidationError(`Task “${task.key}” depends on an unknown task “${dependency}”.`);
      }
    }
    graph.set(task.key, [...new Set(task.dependsOn)]);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();

  function visit(key: string): void {
    if (visiting.has(key)) {
      throw new ValidationError(`The plan contains a circular dependency at task “${key}”.`);
    }
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of graph.get(key) ?? []) visit(dependency);
    visiting.delete(key);
    visited.add(key);
  }

  for (const key of keys) visit(key);
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, stableValue(entry)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

export function payloadHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
