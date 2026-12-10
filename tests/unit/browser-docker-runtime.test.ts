import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DockerBrowserRuntime } from '@/lib/modules/browser/runtime/docker-runtime';

const browserAvailable = existsSync(chromium.executablePath());

let server: Server;
let origin = '';
let temporary: string;
let previousPath: string;

describe.skipIf(!browserAvailable)('docker browser runtime', () => {
  beforeAll(async () => {
    temporary = await mkdtemp(path.join(tmpdir(), 'ae-docker-runtime-'));
    const bin = path.join(temporary, 'bin');
    const runner = path.resolve('src/lib/modules/browser/runtime/runner.mjs');
    await mkdir(bin, { recursive: true });
    const fakeDocker = path.join(bin, 'docker');
    await writeFile(
      fakeDocker,
      [
        '#!/bin/sh',
        'case "$1" in',
        '  version) echo "29.10.1" ;;',
        '  image) echo "sha256:test" ;;',
        '  rm) exit 0 ;;',
        '  create) echo "abcdef123456" ;;',
        `  start) exec "${process.execPath}" "${runner}" ;;`,
        '  *) echo "unexpected docker command: $*" >&2; exit 1 ;;',
        'esac',
      ].join('\n'),
      { mode: 0o700 },
    );
    await chmod(fakeDocker, 0o700);
    previousPath = process.env.PATH ?? '';
    process.env.PATH = `${bin}:${previousPath}`;

    server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<!doctype html><html lang="en"><head><title>Docker runtime probe</title></head><body><h1>Docker runtime probe</h1><button type="button">Continue</button></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind.');
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    process.env.PATH = previousPath;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(temporary, { recursive: true, force: true });
  });

  it('uses docker create then an attached start and speaks the runner protocol', async () => {
    const runtime = new DockerBrowserRuntime();
    expect((await runtime.status()).state).toBe('ready');

    const evidenceDir = path.join(temporary, 'evidence');
    const session = await runtime.start({
      sessionId: 'runtime-test',
      evidenceDir,
      viewport: { name: 'iphone-xr', width: 414, height: 896 },
      allowedOrigin: origin,
      allowedPathPrefix: '/',
      networkMode: 'host-preview',
      timeoutMs: 15_000,
      actionTimeoutMs: 5_000,
    });

    expect(session.browserVersion).toContain('159.');
    const navigation = (await session.send({
      type: 'navigate',
      url: `${origin}/`,
      timeoutMs: 10_000,
    })) as { status: number; title: string };
    expect(navigation).toMatchObject({ status: 200, title: 'Docker runtime probe' });

    const inspection = (await session.send({ type: 'inspect' })) as {
      page: { title: string; buttons: Array<{ name: string }> };
    };
    expect(inspection.page.buttons.map((button) => button.name)).toContain('Continue');

    await session.stop();
  }, 30_000);
});
