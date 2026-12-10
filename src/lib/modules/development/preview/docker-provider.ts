import { spawn } from 'node:child_process';
import { lstat, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ConfigurationError } from '@/lib/platform/errors';
import { getServerEnv } from '@/lib/platform/env';

import { checkPreviewHealth } from './health';
import type {
  PreviewProvider,
  PreviewProviderCreateInput,
  PreviewProviderHealth,
  PreviewProviderStatus,
  PreviewRuntime,
} from './types';

const OUTPUT_LIMIT = 64 * 1024;
const SOCKET_FILE = 'preview.sock';

const PREVIEW_SERVER = String.raw`
import { createServer, request } from 'node:http';
import { createReadStream } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

const root = await realpath(process.env.AE_PREVIEW_ROOT);
const socket = process.env.AE_PREVIEW_SOCKET;
const serviceSocket = process.env.AE_PREVIEW_SERVICE_SOCKET || '';
const mime = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.wasm': 'application/wasm'
};
const allowed = new Set(Object.keys(mime));
const denied = /(^|\/)(package(?:-lock)?\.json|tsconfig\.json|next\.config\.[a-z]+|Dockerfile)$/i;

function fail(res, status, message) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(message);
}

function proxyService(req, res, pathname) {
  if (!serviceSocket) return false;
  if (!pathname.startsWith('/api/')) return false;
  const upstream = request({
    socketPath: serviceSocket,
    path: req.url,
    method: req.method,
    timeout: 15000,
    headers: { host: 'service', accept: req.headers.accept || 'application/json', connection: 'close' },
  }, (response) => {
    let bytes = 0;
    const headers = { ...response.headers, 'cache-control': 'no-store, max-age=0' };
    delete headers['transfer-encoding'];
    res.writeHead(response.statusCode || 502, headers);
    response.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 5 * 1024 * 1024) {
        response.destroy(new Error('Service response too large'));
        res.destroy();
        return;
      }
      res.write(chunk);
    });
    response.on('end', () => res.end());
    response.on('error', () => res.destroy());
  });
  upstream.on('timeout', () => upstream.destroy(new Error('Service request timed out')));
  upstream.on('error', () => fail(res, 502, 'The associated service is unavailable'));
  upstream.end();
  return true;
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://preview').pathname);
  } catch {
    return fail(res, 400, 'Malformed path');
  }
  if (proxyService(req, res, pathname)) return;
  if (pathname.includes('\0') || pathname.includes('\\')) return fail(res, 400, 'Malformed path');
  const segments = pathname.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..' || segment === '.')) return fail(res, 400, 'Path not allowed');
  let target = path.join(root, ...segments);
  if (pathname.endsWith('/') || segments.length === 0) target = path.join(target, 'index.html');
  let info;
  try {
    info = await lstat(target);
  } catch {
    return fail(res, 404, 'Not found');
  }
  if (info.isDirectory()) {
    target = path.join(target, 'index.html');
    try { info = await lstat(target); } catch { return fail(res, 404, 'Not found'); }
  }
  if (!info.isFile() || info.isSymbolicLink()) return fail(res, 404, 'Not found');
  let canonical;
  try { canonical = await realpath(target); } catch { return fail(res, 404, 'Not found'); }
  const relative = path.relative(root, canonical);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return fail(res, 403, 'Forbidden');
  if (denied.test(relative)) return fail(res, 404, 'Not found');
  const ext = path.extname(relative).toLowerCase();
  if (!allowed.has(ext)) return fail(res, 404, 'Not found');
  const headers = {
    'content-type': mime[ext] ?? 'application/octet-stream',
    'content-length': String(info.size),
    'cache-control': 'no-store, max-age=0',
    'x-content-type-options': 'nosniff',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(canonical).on('error', () => res.destroy()).pipe(res);
});

server.listen(socket, () => process.stdout.write('preview-ready\n'));
const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
`;

interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function dockerEnvironment(): NodeJS.ProcessEnv {
  const env = getServerEnv();
  return {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    ...(env.A_E_DEVELOPMENT_DOCKER_HOST ? { DOCKER_HOST: env.A_E_DEVELOPMENT_DOCKER_HOST } : {}),
  };
}

function runDocker(args: string[], timeoutMs = 10_000): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      env: dockerEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    let stdout = '';
    let stderr = '';
    const append = (current: string, chunk: Buffer): string => {
      const next = current + chunk.toString('utf8');
      return Buffer.byteLength(next, 'utf8') <= OUTPUT_LIMIT
        ? next
        : Buffer.from(next, 'utf8').subarray(0, OUTPUT_LIMIT).toString('utf8');
    };
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

function assertSafeMount(value: string): void {
  if (!path.isAbsolute(value) || /[\n\r,:]/.test(value)) {
    throw new ConfigurationError('The preview runtime mount path is not safe.');
  }
}

function containerName(previewId: string): string {
  return `ae-preview-${previewId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
}

export class DockerPreviewProvider implements PreviewProvider {
  readonly id: string;

  constructor(private readonly configured: string = 'docker') {
    this.id = configured;
  }

  async status(): Promise<PreviewProviderStatus> {
    const env = getServerEnv();
    const configured = this.configured;
    if (configured === 'none') {
      return {
        state: 'unavailable',
        provider: 'none',
        detail: 'Preview execution is disabled by configuration.',
        capabilities: [],
      };
    }
    if (configured !== 'docker') {
      return {
        state: 'blocked',
        provider: configured,
        detail: `Preview provider “${configured}” is not implemented. No preview URL will be issued.`,
        capabilities: [],
      };
    }
    if (env.NODE_ENV === 'production' && !env.A_E_DEVELOPMENT_DOCKER_HOST) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail:
          'Production preview execution requires an explicitly configured restricted Docker socket. A E will not use the default unrestricted socket.',
        capabilities: [],
      };
    }
    if (env.A_E_DEVELOPMENT_DOCKER_HOST?.startsWith('unix://')) {
      const socketPath = env.A_E_DEVELOPMENT_DOCKER_HOST.slice('unix://'.length);
      try {
        const info = await stat(socketPath);
        if ((info.mode & 0o002) !== 0) {
          return {
            state: 'blocked',
            provider: 'docker',
            detail:
              'The configured Docker socket is world-writable. Use a rootless or group-restricted broker socket.',
            capabilities: [],
          };
        }
      } catch {
        return {
          state: 'blocked',
          provider: 'docker',
          detail: 'The configured Docker socket does not exist or is not accessible.',
          capabilities: [],
        };
      }
    }
    const version = await runDocker(['version', '--format', '{{.Server.Version}}'], 3_000);
    if (version.code !== 0) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail:
          'Docker is unavailable. Preview runtimes are not started on the host and no URL is issued.',
        capabilities: [],
      };
    }
    const image = await runDocker(
      ['image', 'inspect', env.A_E_DEVELOPMENT_IMAGE, '--format', '{{.Id}}'],
      3_000,
    );
    if (image.code !== 0) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail: `Docker is reachable but image “${env.A_E_DEVELOPMENT_IMAGE}” is not present.`,
        capabilities: [],
      };
    }
    return {
      state: 'ready',
      provider: 'docker',
      detail:
        'Docker preview runtime is available. Containers use no network, a read-only root, a non-root user and workspace-only storage.',
      capabilities: [
        'static-html',
        'static-build-output',
        'unix-socket-proxy',
        'browser-verification',
      ],
    };
  }

  async create(input: PreviewProviderCreateInput): Promise<PreviewRuntime> {
    const status = await this.status();
    if (status.state !== 'ready') throw new ConfigurationError(status.detail);
    assertSafeMount(input.workspaceRoot);
    const env = getServerEnv();
    const runtimeRoot = path.join(path.resolve(env.A_E_PREVIEW_ROOT), 'runtime', input.previewId);
    const socketDir = path.join(runtimeRoot, 'socket');
    const harness = path.join(runtimeRoot, 'server.mjs');
    const socketPath = path.join(socketDir, SOCKET_FILE);
    const serviceSocketPath = input.serviceSocketPath ?? null;
    if (serviceSocketPath) {
      if (!path.isAbsolute(serviceSocketPath) || /[\n\r,:]/.test(serviceSocketPath)) {
        throw new ConfigurationError('The associated service socket path is not safe.');
      }
      assertSafeMount(path.dirname(serviceSocketPath));
    }
    await mkdir(socketDir, { recursive: true, mode: 0o700 });
    await writeFile(harness, PREVIEW_SERVER, { encoding: 'utf8', mode: 0o600 });
    const name = containerName(input.previewId);
    const uid = typeof process.getuid === 'function' ? process.getuid() : 10001;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 10001;
    const output = input.outputDir ? `/workspace/${input.outputDir}` : '/workspace';
    const args = [
      'run',
      '-d',
      '--rm',
      '--name',
      name,
      '--label',
      `ae.preview=${input.previewId}`,
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      String(input.limits.pidsLimit),
      '--memory',
      `${input.limits.memoryMb}m`,
      '--cpus',
      String(input.limits.cpuLimit),
      '--user',
      `${uid}:${gid}`,
      '--tmpfs',
      `/tmp:rw,nosuid,nodev,size=${Math.min(input.limits.diskMb, 256)}m`,
      '--volume',
      `${input.workspaceRoot}:/workspace:ro`,
      '--volume',
      `${harness}:/opt/ae-preview/server.mjs:ro`,
      '--volume',
      `${socketDir}:/run/ae-preview:rw`,
      '--env',
      `AE_PREVIEW_ROOT=${output}`,
      '--env',
      'AE_PREVIEW_SOCKET=/run/ae-preview/preview.sock',
      ...(serviceSocketPath
        ? [
            '--volume',
            `${path.dirname(serviceSocketPath)}:/run/ae-service:ro`,
            '--env',
            `AE_PREVIEW_SERVICE_SOCKET=/run/ae-service/${path.basename(serviceSocketPath)}`,
          ]
        : []),
      env.A_E_DEVELOPMENT_IMAGE,
      'node',
      '/opt/ae-preview/server.mjs',
    ];
    const started = await runDocker(args, 30_000);
    if (started.code !== 0 || !/^[a-f0-9]{12,64}$/i.test(started.stdout)) {
      await rm(runtimeRoot, { recursive: true, force: true });
      throw new ConfigurationError(started.stderr || 'The preview container did not start.');
    }
    const runtime: PreviewRuntime = {
      previewId: input.previewId,
      runtimeIdentifier: started.stdout,
      internalPort: 0,
      socketPath,
      publicRoute: null,
      workspaceRoot: input.workspaceRoot,
      outputDir: input.outputDir,
      limits: input.limits,
      serviceSocketPath,
    };
    const deadline = Date.now() + input.limits.startupTimeoutMs;
    while (Date.now() < deadline) {
      try {
        const info = await lstat(socketPath);
        if (info.isSocket()) return runtime;
      } catch {
        // Wait for the server to bind the socket.
      }
      const state = await this.inspect(runtime);
      if (!state.running) {
        const logs = await this.logs(runtime, 80).catch(() => '');
        await this.destroy(runtime).catch(() => undefined);
        throw new ConfigurationError(
          `The preview runtime exited before becoming ready. ${logs}`.trim(),
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const logs = await this.logs(runtime, 80).catch(() => '');
    await this.destroy(runtime).catch(() => undefined);
    throw new ConfigurationError(
      `The preview runtime did not become ready in time. ${logs}`.trim(),
    );
  }

  async inspect(runtime: PreviewRuntime): Promise<{ running: boolean; detail: string }> {
    const result = await runDocker([
      'inspect',
      '--format',
      '{{.State.Running}} {{.State.Status}} {{.State.ExitCode}}',
      runtime.runtimeIdentifier,
    ]);
    if (result.code !== 0) return { running: false, detail: result.stderr || 'Runtime not found.' };
    const [running, status, exit] = result.stdout.split(' ');
    return {
      running: running === 'true',
      detail: `container=${status ?? 'unknown'} exit=${exit ?? 'unknown'}`,
    };
  }

  async start(runtime: PreviewRuntime): Promise<PreviewRuntime> {
    return this.create({
      previewId: runtime.previewId,
      ownerId: '',
      workspaceId: '',
      workspaceRoot: runtime.workspaceRoot,
      outputDir: runtime.outputDir,
      limits: runtime.limits,
      serviceSocketPath: runtime.serviceSocketPath ?? null,
    });
  }

  async stop(runtime: PreviewRuntime): Promise<void> {
    await runDocker(['stop', '-t', '3', runtime.runtimeIdentifier], 10_000);
    await runDocker(['rm', '-f', runtime.runtimeIdentifier], 10_000);
    await rm(path.dirname(runtime.socketPath), { recursive: true, force: true });
    await rm(path.join(path.dirname(path.dirname(runtime.socketPath)), 'server.mjs'), {
      force: true,
    });
  }

  async restart(runtime: PreviewRuntime): Promise<PreviewRuntime> {
    await this.stop(runtime);
    return this.create({
      previewId: runtime.previewId,
      ownerId: '',
      workspaceId: '',
      workspaceRoot: runtime.workspaceRoot,
      outputDir: runtime.outputDir,
      limits: runtime.limits,
      serviceSocketPath: runtime.serviceSocketPath ?? null,
    });
  }

  async health(runtime: PreviewRuntime): Promise<PreviewProviderHealth> {
    return checkPreviewHealth(runtime.socketPath, runtime.limits.healthTimeoutMs);
  }

  async logs(runtime: PreviewRuntime, limit = 100): Promise<string> {
    const result = await runDocker([
      'logs',
      '--tail',
      String(Math.min(500, Math.max(1, limit))),
      runtime.runtimeIdentifier,
    ]);
    return `${result.stdout}\n${result.stderr}`.trim().slice(0, OUTPUT_LIMIT);
  }

  async expire(runtime: PreviewRuntime): Promise<void> {
    await this.stop(runtime);
  }

  async destroy(runtime: PreviewRuntime): Promise<void> {
    await this.stop(runtime);
  }
}
