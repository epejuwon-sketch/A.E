// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { systemStatusTool } from '@/lib/modules/tools/builtin/system-status';
import { ToolRegistry } from '@/lib/modules/tools/registry';
import { defineTool } from '@/lib/modules/tools/types';
import type { Logger } from '@/lib/platform/logger';
import { NotFoundError, ValidationError } from '@/lib/platform/errors';
import { ok } from '@/lib/platform/result';
import { APP_VERSION } from '@/lib/version';

const silent: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silent,
};

const context = { session: null, logger: silent };

describe('tool registry', () => {
  it('requires namespaced names', () => {
    const registry = new ToolRegistry();
    const tool = defineTool({
      name: 'unnamespaced',
      description: 'x',
      risk: 'read',
      input: z.object({}),
      execute: () => Promise.resolve(ok({})),
    });
    expect(() => registry.register(tool)).toThrow(/namespaced/);
  });

  it('rejects duplicate registration', () => {
    const registry = new ToolRegistry();
    registry.register(systemStatusTool);
    expect(() => registry.register(systemStatusTool)).toThrow(/already registered/);
  });

  it('validates input before execution', async () => {
    const registry = new ToolRegistry();
    const tool = defineTool({
      name: 'math.add',
      description: 'Add two numbers.',
      risk: 'read',
      input: z.object({ a: z.number(), b: z.number() }),
      execute: (input) => Promise.resolve(ok(input.a + input.b)),
    });
    registry.register(tool);

    await expect(registry.execute('math.add', { a: 2, b: 3 }, context)).resolves.toEqual(ok(5));
    const failure = await registry.execute('math.add', { a: 'two' }, context);
    expect(failure.ok).toBe(false);
    if (!failure.ok) expect(failure.error).toBeInstanceOf(ValidationError);
  });

  it('returns a not-found error for unknown tools', async () => {
    const registry = new ToolRegistry();
    const result = await registry.execute('missing.tool', {}, context);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(NotFoundError);
  });

  it('executes the read-only system status tool', async () => {
    const registry = new ToolRegistry();
    registry.register(systemStatusTool);

    const result = await registry.execute('system.status', {}, context);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const value = result.value as { version: string; capabilities: { devSession: boolean } };
      expect(value.version).toBe(APP_VERSION);
      expect(value.capabilities.devSession).toBe(false);
    }
  });

  it('advertises risk and confirmation metadata', () => {
    const registry = new ToolRegistry();
    registry.register(systemStatusTool);
    expect(registry.list()).toEqual([
      {
        name: 'system.status',
        description: expect.any(String) as string,
        risk: 'read',
        requiresConfirmation: false,
      },
    ]);
  });
});
