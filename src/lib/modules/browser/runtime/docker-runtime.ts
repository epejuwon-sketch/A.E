import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { access, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { ConfigurationError } from '@/lib/platform/errors';

import type { BrowserViewport } from '../types';

const OUTPUT_LIMIT = 64 * 1024;

export interface BrowserRuntimeStatus {
  state: 'ready' | 'blocked';
  detail: string;
  image: string;
  browserVersion: string | null;
  isolation: string[];
}

export interface BrowserRuntimeStartInput {
  sessionId: string;
  evidenceDir: string;
  viewport: BrowserViewport;
  allowedOrigin: string;
  allowedPathPrefix: string;
  networkMode: 'host-preview' | 'bridge';
  timeoutMs: number;
  actionTimeoutMs: number;
}

export interface BrowserRuntimeCommand {
  type: string;
  [key: string]: unknown;
}

export interface BrowserRuntimeSession {
  readonly browserVersion: string;
  send(command: BrowserRuntimeCommand, timeoutMs?: number): Promise<unknown>;
  stop(): Promise<void>;
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env = getServerEnv();
  return {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    ...(env.A_E_DEVELOPMENT_DOCKER_HOST ? { DOCKER_HOST: env.A_E_DEVELOPMENT_DOCKER_HOST } : {}),
  };
}

function docker(
  args: string[],
  timeoutMs = 5_000,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      env: dockerEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      output = `${output}${chunk.toString('utf8')}`.slice(-OUTPUT_LIMIT);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output = `${output}${chunk.toString('utf8')}`.slice(-OUTPUT_LIMIT);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: null, output });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output: output.trim() });
    });
  });
}

function containerName(sessionId: string): string {
  return `ae-browser-${sessionId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
}

function safeMount(value: string, label: string): void {
  if (!path.isAbsolute(value) || /[\n\r,:]/.test(value)) {
    throw new ConfigurationError(`${label} is not safe for Docker.`);
  }
}

export class DockerBrowserRuntime {
  private readonly image: string;
  private readonly runnerPath: string;
  private readonly playwrightPath: string;
  private readonly playwrightCorePath: string;

  constructor() {
    const env = getServerEnv();
    this.image = env.A_E_BROWSER_IMAGE;
    this.runnerPath = path.resolve(process.cwd(), 'src/lib/modules/browser/runtime/runner.mjs');
    this.playwrightPath = path.resolve(process.cwd(), 'node_modules/playwright');
    this.playwrightCorePath = path.resolve(process.cwd(), 'node_modules/playwright-core');
  }

  async status(): Promise<BrowserRuntimeStatus> {
    const env = getServerEnv();
    const isolation = [
      'docker',
      'network:host-preview-only',
      'read-only-root',
      'cap-drop:ALL',
      'no-new-privileges',
      'pids-limit',
      'memory-limit',
      'cpu-limit',
      'no-docker-socket',
      'no-workspace-mount',
      'synthetic-evidence-only',
      'playwright',
    ];
    if (env.NODE_ENV === 'production' && !env.A_E_DEVELOPMENT_DOCKER_HOST) {
      return {
        state: 'blocked',
        detail:
          'Docker is unavailable: production browser sessions require an explicitly configured restricted Docker socket. A E will not launch a host browser.',
        image: this.image,
        browserVersion: null,
        isolation,
      };
    }
    if (env.A_E_DEVELOPMENT_DOCKER_HOST?.startsWith('unix://')) {
      const socketPath = env.A_E_DEVELOPMENT_DOCKER_HOST.slice('unix://'.length);
      try {
        const info = await stat(socketPath);
        if ((info.mode & 0o002) !== 0) {
          return {
            state: 'blocked',
            detail:
              'The configured Docker socket is world-writable. Use a rootless or group-restricted broker socket.',
            image: this.image,
            browserVersion: null,
            isolation,
          };
        }
      } catch {
        return {
          state: 'blocked',
          detail: 'The configured Docker socket does not exist or is not accessible.',
          image: this.image,
          browserVersion: null,
          isolation,
        };
      }
    }
    const version = await docker(['version', '--format', '{{.Server.Version}}'], 3_000);
    if (version.code !== 0) {
      return {
        state: 'blocked',
        detail:
          'Docker is unavailable. Browser sessions are not launched on the host and no session is issued.',
        image: this.image,
        browserVersion: null,
        isolation,
      };
    }
    const image = await docker(['image', 'inspect', this.image, '--format', '{{.Id}}'], 3_000);
    if (image.code !== 0) {
      return {
        state: 'blocked',
        detail: `Docker is reachable but the browser image “${this.image}” is not present. Pull it before starting a session.`,
        image: this.image,
        browserVersion: null,
        isolation,
      };
    }
    for (const [label, value] of [
      ['runner', this.runnerPath],
      ['Playwright module', this.playwrightPath],
      ['Playwright core module', this.playwrightCorePath],
    ] as const) {
      try {
        await access(value);
      } catch {
        return {
          state: 'blocked',
          detail: `The browser runtime ${label} is missing from this deployment.`,
          image: this.image,
          browserVersion: null,
          isolation,
        };
      }
    }
    return {
      state: 'ready',
      detail: `Isolated Chromium browser sessions are ready with image “${this.image}”.`,
      image: this.image,
      browserVersion: 'Playwright 1.65.2 / Chromium bundled by the image',
      isolation,
    };
  }

  async start(input: BrowserRuntimeStartInput): Promise<BrowserRuntimeSession> {
    const env = getServerEnv();
    const status = await this.status();
    if (status.state !== 'ready') throw new ConfigurationError(status.detail);
    safeMount(input.evidenceDir, 'The browser evidence directory');
    await mkdir(input.evidenceDir, { recursive: true, mode: 0o700 });
    const uid = typeof process.getuid === 'function' ? process.getuid() : 10001;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 10001;
    const name = containerName(input.sessionId);
    const args = [
      'create',
      '--name',
      name,
      '--label',
      `ae.browser=${input.sessionId}`,
      '--network',
      input.networkMode === 'host-preview' ? 'host' : 'bridge',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      String(env.A_E_BROWSER_PIDS_LIMIT),
      '--memory',
      `${env.A_E_BROWSER_MEMORY_MB}m`,
      '--cpus',
      String(env.A_E_BROWSER_CPUS),
      '--shm-size',
      '1g',
      '--user',
      `${uid}:${gid}`,
      '--tmpfs',
      '/tmp:rw,nosuid,nodev,size=256m',
      '--volume',
      `${this.runnerPath}:/runner/runner.mjs:ro`,
      '--volume',
      `${this.playwrightPath}:/runner/node_modules/playwright:ro`,
      '--volume',
      `${this.playwrightCorePath}:/runner/node_modules/playwright-core:ro`,
      '--volume',
      `${input.evidenceDir}:/evidence:rw`,
      '--env',
      'PLAYWRIGHT_BROWSERS_PATH=/ms-playwright',
      '--env',
      'HOME=/tmp',
      this.image,
      'node',
      '/runner/runner.mjs',
    ];

    await docker(['rm', '-f', name], 10_000);
    const created = await docker(args, 15_000);
    if (created.code !== 0) {
      throw new ConfigurationError(created.output || 'The browser container could not be created.');
    }
    const child = spawn('docker', ['start', '-a', '-i', name], {
      env: dockerEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });
    const session = new DockerBrowserSession(child, name, input.timeoutMs);
    try {
      await session.waitForReady();
      const started = (await session.send(
        {
          type: 'start',
          allowedOrigin: input.allowedOrigin,
          allowedPathPrefix: input.allowedPathPrefix,
          viewport: input.viewport,
          actionTimeoutMs: input.actionTimeoutMs,
        },
        input.timeoutMs,
      )) as { browserVersion?: string };
      session.browserVersion = started.browserVersion ?? status.browserVersion ?? 'unknown';
      return session;
    } catch (error) {
      await session.stop();
      throw error;
    }
  }

  async stop(sessionId: string): Promise<void> {
    await docker(['rm', '-f', containerName(sessionId)], 10_000);
  }

  async cleanupOrphans(sessionIds: string[]): Promise<void> {
    for (const id of sessionIds) await this.stop(id);
  }
}

class DockerBrowserSession implements BrowserRuntimeSession {
  browserVersion = 'unknown';
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >();
  private buffer = '';
  private stderr = '';
  private nextId = 1;
  private closed = false;
  private ready = false;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((error: Error) => void) | null = null;

  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly containerName: string,
    private readonly readyTimeoutMs: number,
  ) {
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr.on('data', (chunk: string) => {
      this.stderr = `${this.stderr}${chunk}`.slice(-OUTPUT_LIMIT);
    });
    child.on('error', (error) => this.fail(error));
    child.on('close', () => this.fail(new Error('The browser runtime exited unexpectedly.')));
  }

  waitForReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.readyResolve = null;
        this.readyReject = null;
        reject(new Error('The isolated browser runtime did not become ready before the deadline.'));
      }, this.readyTimeoutMs);
      this.readyResolve = () => {
        clearTimeout(timer);
        this.readyResolve = null;
        this.readyReject = null;
        resolve();
      };
      this.readyReject = (error) => {
        clearTimeout(timer);
        this.readyResolve = null;
        this.readyReject = null;
        reject(error);
      };
    });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      let message: {
        ready?: boolean;
        id?: number;
        ok?: boolean;
        result?: unknown;
        error?: { message?: string };
      };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        continue;
      }
      if (message.ready) {
        this.ready = true;
        this.readyResolve?.();
        continue;
      }
      if (typeof message.id !== 'number') continue;
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error?.message ?? 'The browser command failed.'));
    }
  }

  private fail(error: Error): void {
    if (this.closed) return;
    this.closed = true;
    this.readyReject?.(error);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  send(command: BrowserRuntimeCommand, timeoutMs = 15_000): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('The browser runtime is not available.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.pending.delete(id);
          reject(new Error('The browser command exceeded its deadline.'));
        },
        Math.max(500, timeoutMs),
      );
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify({ id, ...command })}\n`);
    });
  }

  async stop(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      this.child.stdin.end();
    } catch {
      // The process may already have closed.
    }
    this.child.kill('SIGTERM');
    await docker(['rm', '-f', this.containerName], 10_000);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('The browser runtime was stopped.'));
    }
    this.pending.clear();
  }
}

let runtime: DockerBrowserRuntime | null = null;

export function getBrowserRuntime(): DockerBrowserRuntime {
  runtime ??= new DockerBrowserRuntime();
  return runtime;
}
