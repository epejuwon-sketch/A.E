import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const browserAvailable = existsSync(chromium.executablePath());

let server: Server;
let origin = '';
let child: ChildProcessWithoutNullStreams;
let nextId = 1;
let buffer = '';
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();

function request(command: Record<string, unknown>): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    child.stdin.write(`${JSON.stringify({ id, ...command })}\n`);
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error(`Runner command ${id} timed out.`));
    }, 15_000);
  });
}

describe.skipIf(!browserAvailable)('browser runner protocol', () => {
  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/api/preview/token/about') {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(
          '<!doctype html><html lang="en"><head><title>About probe</title></head><body><h1>About</h1><a href="/api/preview/token/">Home</a></body></html>',
        );
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<!doctype html><html lang="en"><head><title>Runner probe</title></head><body><h1>Runner probe</h1><label>Email <input name="email" type="email"></label><button type="button">Continue</button><a href="/api/preview/token/about">About</a></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind.');
    origin = `http://127.0.0.1:${address.port}`;

    child = spawn(process.execPath, [path.resolve('src/lib/modules/browser/runtime/runner.mjs')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message: { id?: number; ok?: boolean; result?: unknown; error?: { message?: string } };
        try {
          message = JSON.parse(line) as typeof message;
        } catch {
          continue;
        }
        if (typeof message.id !== 'number') continue;
        const entry = pending.get(message.id);
        if (!entry) continue;
        pending.delete(message.id);
        if (message.ok) entry.resolve(message.result);
        else entry.reject(new Error(message.error?.message ?? 'Runner command failed.'));
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  afterAll(async () => {
    child?.stdin.end();
    child?.kill('SIGTERM');
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('starts at the iPhone XR viewport, navigates, inspects and asserts', async () => {
    const started = (await request({
      type: 'start',
      allowedOrigin: origin,
      allowedPathPrefix: '/api/preview/token/',
      viewport: { width: 414, height: 896 },
      actionTimeoutMs: 5_000,
    })) as { browserVersion: string; viewport: { width: number; height: number } };
    expect(started.viewport).toEqual({ width: 414, height: 896 });
    expect(started.browserVersion).toBeTruthy();

    const navigation = (await request({
      type: 'navigate',
      url: `${origin}/api/preview/token/`,
      timeoutMs: 10_000,
    })) as { status: number; title: string };
    expect(navigation.status).toBe(200);
    expect(navigation.title).toBe('Runner probe');

    const inspection = (await request({ type: 'inspect' })) as {
      page: { title: string; buttons: Array<{ name: string }>; inputs: Array<{ name: string }> };
    };
    expect(inspection.page.title).toBe('Runner probe');
    expect(inspection.page.buttons.map((button) => button.name)).toContain('Continue');
    expect(inspection.page.inputs.map((input) => input.name)).toContain('Email');

    const asserted = (await request({
      type: 'assert',
      outcomes: [
        { type: 'title_contains', value: 'Runner' },
        { type: 'text_visible', value: 'Runner probe' },
        {
          type: 'element_visible',
          locator: { strategy: 'role', role: 'button', name: 'Continue' },
        },
      ],
    })) as { results: Array<{ passed: boolean }> };
    expect(asserted.results).toHaveLength(3);
    expect(asserted.results.every((result) => result.passed)).toBe(true);

    const clicked = (await request({
      type: 'act',
      action: 'click',
      locator: { strategy: 'role', role: 'link', name: 'About' },
      timeoutMs: 5_000,
    })) as { url: string; title: string };
    expect(clicked.title).toBe('About probe');
    expect(clicked.url).toContain('/about');
  });

  it('refuses navigation outside the allowed preview path', async () => {
    await expect(
      request({ type: 'navigate', url: `${origin}/private`, timeoutMs: 5_000 }),
    ).rejects.toThrow('outside the allowed scope');
  });

  it('refuses a script URL through a page interaction', async () => {
    await expect(
      request({
        type: 'act',
        action: 'navigate',
        url: 'javascript:alert(1)',
        timeoutMs: 5_000,
      }),
    ).rejects.toThrow();
  });
});
