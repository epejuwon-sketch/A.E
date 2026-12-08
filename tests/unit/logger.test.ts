// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createLogger } from '@/lib/platform/logger';

function capture(level = 'debug') {
  process.env.LOG_LEVEL = level;
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  return {
    lines: () =>
      write.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>),
    write,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LOG_LEVEL;
});

describe('structured logger', () => {
  it('emits JSON lines with bindings and fields', () => {
    const { lines } = capture();
    createLogger({ service: 'a-e' }).info('session.created', { role: 'admin' });

    const [record] = lines();
    expect(record).toMatchObject({
      level: 'info',
      msg: 'session.created',
      service: 'a-e',
      role: 'admin',
    });
    expect(typeof record?.ts).toBe('string');
  });

  it('redacts sensitive keys at any depth', () => {
    const { lines } = capture();
    const log = createLogger();
    log.info('auth.attempt', {
      authorization: 'Bearer abc',
      nested: { apiKey: 'secret', cookie: 'value', safe: 'visible' },
      list: [{ password: 'p' }],
    });

    const record = lines()[0] as Record<string, unknown>;
    expect(record.authorization).toBe('[redacted]');
    expect(record.nested).toEqual({ apiKey: '[redacted]', cookie: '[redacted]', safe: 'visible' });
    expect(record.list).toEqual([{ password: '[redacted]' }]);
  });

  it('serialises errors without losing the message', () => {
    const { lines } = capture();
    createLogger().error('failure', { error: new Error('boom') });

    const record = lines()[0] as { error: { message: string; name: string } };
    expect(record.error.name).toBe('Error');
    expect(record.error.message).toBe('boom');
  });

  it('respects the configured level', () => {
    const { lines } = capture('warn');
    const log = createLogger();
    log.debug('hidden');
    log.warn('shown');
    expect(lines()).toHaveLength(1);
    expect(lines()[0]?.msg).toBe('shown');
  });

  it('truncates very long strings', () => {
    const { lines } = capture();
    createLogger().info('long', { text: 'x'.repeat(5000) });
    expect(String((lines()[0] as { text: string }).text).length).toBeLessThan(2100);
  });
});
