import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createFakePreviews, createFakeRuntime, createTestService } from './browser-helpers';

const viewport = { name: 'iphone-xr', width: 414, height: 896 };

describe('browser sessions', () => {
  it('starts an isolated session from a preview and records the page', async () => {
    const calls: Array<{ type: string; [key: string]: unknown }> = [];
    const service = createTestService({ runtime: createFakeRuntime({ calls }) });
    const owner = `session-owner-${randomUUID()}`;

    const created = await service.createSession(owner, {
      previewId: randomUUID(),
      allowExternal: false,
      viewport,
      ttlMinutes: 5,
    });

    expect(created.session.status).toBe('ready');
    expect(created.session.ownerId).toBe(owner);
    expect(created.session.browserVersion).toBe('test-chromium');
    expect(created.session.executionPolicy.allowedPathPrefix).toBe('/api/preview/');
    expect(created.page?.page.title).toBe('Generated app');
    expect(calls.map((call) => call.type)).toEqual(['navigate', 'inspect']);

    const inspected = await service.inspect(owner, created.session.id);
    expect(inspected.page.counts.buttons).toBe(1);
    expect(inspected.page.visibleText).toContain('Generated app');

    const evidence = await service.screenshot(owner, created.session.id);
    expect(evidence.path).toContain(created.session.id);
    expect(evidence.hash).toHaveLength(64);

    const stopped = await service.stop(owner, created.session.id);
    expect(stopped.status).toBe('stopped');
    await expect(service.getSession(owner, created.session.id)).resolves.toMatchObject({
      status: 'stopped',
    });
  });

  it('does not expose one owner session to another owner', async () => {
    const service = createTestService();
    const owner = `session-owner-${randomUUID()}`;
    const other = `session-owner-${randomUUID()}`;
    const created = await service.createSession(owner, {
      previewId: randomUUID(),
      allowExternal: false,
      viewport,
      ttlMinutes: 5,
    });

    await expect(service.getSession(other, created.session.id)).rejects.toThrow(
      'browser session was not found',
    );
    await expect(service.inspect(other, created.session.id)).rejects.toThrow(
      'browser session was not found',
    );
    await service.stop(owner, created.session.id);
  });

  it('refuses to start from a preview that is not running', async () => {
    const service = createTestService({ previews: createFakePreviews({ state: 'stopped' }) });
    await expect(
      service.createSession(`session-owner-${randomUUID()}`, {
        previewId: randomUUID(),
        allowExternal: false,
        viewport,
      }),
    ).rejects.toThrow('preview is not running');
  });

  it('blocks external browsing unless the owner policy is enabled', async () => {
    const service = createTestService();
    await expect(
      service.createSession(`session-owner-${randomUUID()}`, {
        url: 'https://example.com/',
        viewport,
        allowExternal: true,
      }),
    ).rejects.toThrow('External browser browsing is disabled');
  });

  it('revokes a session so it can no longer be used', async () => {
    const service = createTestService();
    const owner = `session-owner-${randomUUID()}`;
    const created = await service.createSession(owner, {
      previewId: randomUUID(),
      allowExternal: false,
      viewport,
    });

    const revoked = await service.revoke(owner, created.session.id);
    expect(revoked.status).toBe('revoked');
    await expect(service.inspect(owner, created.session.id)).rejects.toThrow('revoked');
  });
});
