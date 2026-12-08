import { describe, expect, it } from 'vitest';

import {
  validateGeneratedPlan,
  validateTaskGraph,
  type CapabilityDescriptor,
} from '@/lib/modules/planning';

const capabilities: CapabilityDescriptor[] = [
  {
    id: 'planning.validate',
    name: 'Plan validation',
    description: 'Validate a plan.',
    module: 'planning',
    status: 'operational',
    runnable: true,
    permission: 'member',
    risk: 'low',
    executionSupport: 'internal',
    approvalPolicy: 'none',
    inputSchema: 'plan',
    outputSchema: 'validated plan',
    requirements: [],
  },
  {
    id: 'documents.local_index',
    name: 'Document index',
    description: 'Search local documents.',
    module: 'documents',
    status: 'operational',
    runnable: true,
    permission: 'member',
    risk: 'low',
    executionSupport: 'none',
    approvalPolicy: 'none',
    inputSchema: 'query',
    outputSchema: 'chunks',
    requirements: [],
  },
];

function plan(tasks: unknown[]) {
  return JSON.stringify({
    intendedOutcome: 'Produce a verified result.',
    summary: 'A short plan.',
    tasks,
  });
}

function task(key: string, dependsOn: string[] = [], capability = 'planning.validate') {
  return {
    key,
    title: `Task ${key}`,
    description: `Do ${key}`,
    dependsOn,
    capabilities: [capability],
    inputs: [],
    expectedOutputs: ['A result'],
    preconditions: [],
    risk: 'low',
    approvalRequired: false,
    optional: false,
    conditional: null,
    estimatedComplexity: 'small',
  };
}

describe('plan validation', () => {
  it('accepts sequential and independent tasks', () => {
    const result = validateGeneratedPlan(
      plan([task('research'), task('draft', ['research']), task('review')]),
      { maxTasks: 10, capabilities },
    );
    expect(result.tasks).toHaveLength(3);
    expect(result.tasks[1]!.dependsOn).toEqual(['research']);
  });

  it('rejects unknown capabilities', () => {
    expect(() =>
      validateGeneratedPlan(plan([task('research', [], 'made.up_capability')]), {
        maxTasks: 10,
        capabilities,
      }),
    ).toThrow(/unregistered capability/i);
  });

  it('rejects circular dependencies', () => {
    expect(() =>
      validateGeneratedPlan(plan([task('a', ['b']), task('b', ['a'])]), {
        maxTasks: 10,
        capabilities,
      }),
    ).toThrow(/circular dependency/i);
  });

  it('rejects missing dependency keys', () => {
    expect(() =>
      validateGeneratedPlan(plan([task('a', ['missing'])]), { maxTasks: 10, capabilities }),
    ).toThrow(/unknown task/i);
  });

  it('rejects self-dependencies', () => {
    expect(() => validateTaskGraph([{ key: 'a', dependsOn: ['a'] }])).toThrow(/itself/i);
  });

  it('enforces the task limit', () => {
    expect(() =>
      validateGeneratedPlan(plan([task('a'), task('b'), task('c')]), {
        maxTasks: 2,
        capabilities,
      }),
    ).toThrow(/at most 2 tasks/i);
  });

  it('rejects malformed JSON and schema violations', () => {
    expect(() => validateGeneratedPlan('not json', { maxTasks: 10, capabilities })).toThrow(
      /valid JSON/i,
    );
    expect(() =>
      validateGeneratedPlan(
        JSON.stringify({ intendedOutcome: 'x', summary: 'y', tasks: [{ key: 'A' }] }),
        { maxTasks: 10, capabilities },
      ),
    ).toThrow(/schema validation/i);
  });

  it('rejects a plan made only of optional tasks', () => {
    expect(() =>
      validateGeneratedPlan(plan([{ ...task('a'), optional: true }]), {
        maxTasks: 10,
        capabilities,
      }),
    ).toThrow(/required task/i);
  });
});
