import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  createFakePreviews,
  createFakeRuntime,
  createTestService,
  testSnapshot,
} from './browser-helpers';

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

  it('persists bounded console, network and accessibility diagnostics', async () => {
    const snapshot = testSnapshot();
    snapshot.console = [
      {
        type: 'error',
        text: 'ReferenceError: missing is not defined',
        location: 'http://127.0.0.1/app.js:1:1',
        pageUrl: snapshot.page.url,
        at: new Date().toISOString(),
      },
    ];
    snapshot.network = [
      {
        method: 'GET',
        url: 'http://127.0.0.1/missing.png',
        status: 404,
        resourceType: 'image',
        failure: null,
        durationMs: 12,
        at: new Date().toISOString(),
      },
    ];
    snapshot.accessibility = [
      {
        rule: 'image-alt',
        severity: 'warning',
        element: 'img',
        evidence: 'The image has no alt attribute.',
        suggestedCorrection: 'Add alt text.',
        automated: true,
      },
    ];
    const service = createTestService({ runtime: createFakeRuntime({ snapshot }) });
    const owner = `diagnostics-owner-${randomUUID()}`;
    const created = await service.createSession(owner, {
      previewId: randomUUID(),
      allowExternal: false,
      viewport,
      ttlMinutes: 5,
    });

    const inspected = await service.inspect(owner, created.session.id);
    expect(inspected.console[0]?.text).toContain('ReferenceError');
    expect(inspected.network[0]?.status).toBe(404);
    expect(inspected.accessibility[0]?.rule).toBe('image-alt');
    await service.stop(owner, created.session.id);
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
