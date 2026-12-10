import { spawn } from 'node:child_process';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { ConfigurationError } from '@/lib/platform/errors';

import { requestPreviewSocket } from '../preview/health';
import type { ServiceHealthState, ServiceRecord } from '../projects/types';

export interface ServiceRuntimeStatus {
  state: 'ready' | 'blocked';
  detail: string;
  image: string;
}

export interface ServiceStartInput {
  service: ServiceRecord;
  workspaceRoot: string;
  socketDir: string;
  executable: string;
  args: string[];
  databasePath?: string | null;
}

export interface ServiceRuntimeResult {
  running: boolean;
  detail: string;
  logs: string;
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
      output += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: null, output });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output: output.trim().slice(0, 32 * 1024) });
    });
  });
}

function safePath(value: string, label: string): void {
  if (!path.isAbsolute(value) || /[\n\r,:]/.test(value)) {
    throw new ConfigurationError(`${label} is not safe for Docker.`);
  }
}

function containerName(serviceId: string): string {
  return `ae-service-${serviceId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
}

async function waitForSocket(socketPath: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const info = await stat(socketPath);
      if (info.isSocket()) return true;
    } catch {
      // The service is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

export class DockerServiceRuntime {
  async status(): Promise<ServiceRuntimeStatus> {
    const env = getServerEnv();
    if (env.NODE_ENV === 'production' && !env.A_E_DEVELOPMENT_DOCKER_HOST) {
      return {
        state: 'blocked',
        detail:
          'Production service runtime requires an explicitly configured restricted Docker socket.',
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    const version = await docker(['version', '--format', '{{.Server.Version}}'], 3_000);
    if (version.code !== 0) {
      return {
        state: 'blocked',
        detail: 'Docker is unavailable; services will not run on the host.',
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    const image = await docker(
      ['image', 'inspect', env.A_E_DEVELOPMENT_IMAGE, '--format', '{{.Id}}'],
      3_000,
    );
    if (image.code !== 0) {
      return {
        state: 'blocked',
        detail: `Docker image “${env.A_E_DEVELOPMENT_IMAGE}” is not present.`,
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    return {
      state: 'ready',
      detail: 'Isolated service runtime is ready.',
      image: env.A_E_DEVELOPMENT_IMAGE,
    };
  }

  async start(input: ServiceStartInput): Promise<ServiceRuntimeResult> {
    const env = getServerEnv();
    const status = await this.status();
    if (status.state !== 'ready') {
      return { running: false, detail: status.detail, logs: '' };
    }
    safePath(input.workspaceRoot, 'The workspace mount path');
    safePath(input.socketDir, 'The service socket directory');
    await mkdir(input.socketDir, { recursive: true, mode: 0o700 });
    const socketPath = path.join(input.socketDir, 'service.sock');
    await rm(socketPath, { force: true });
    const uid = typeof process.getuid === 'function' ? process.getuid() : 10001;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 10001;
    const name = containerName(input.service.id);
    const workdir =
      input.service.projectPath === '.'
        ? '/workspace'
        : `/workspace/${input.service.projectPath.replace(/^\/+/, '')}`;
    const dataDir = path.join(input.workspaceRoot, '.ae-data');
    const args = [
      'run',
      '-d',
      '--rm',
      '--name',
      name,
      '--label',
      `ae.service=${input.service.id}`,
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      String(input.service.resourceLimits.pidsLimit),
      '--memory',
      `${input.service.resourceLimits.memoryMb}m`,
      '--cpus',
      String(input.service.resourceLimits.cpuLimit),
      '--user',
      `${uid}:${gid}`,
      '--tmpfs',
      '/tmp:rw,nosuid,nodev,size=128m',
      '--volume',
      `${input.workspaceRoot}:/workspace:ro`,
      '--volume',
      `${input.socketDir}:/run/ae-service:rw`,
      '--workdir',
      workdir,
      '--env',
      'HOME=/tmp',
      '--env',
      'NODE_ENV=production',
      '--env',
      'AE_SERVICE_SOCKET=/run/ae-service/service.sock',
    ];
    if (input.databasePath) {
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      args.push(
        '--volume',
        `${dataDir}:/workspace/.ae-data:rw`,
        '--env',
        'AE_DATABASE_PATH=/workspace/.ae-data/app.db',
      );
    }
    args.push(env.A_E_DEVELOPMENT_IMAGE, input.executable, ...input.args);
    const started = await docker(args, 10_000);
    if (started.code !== 0) {
      return {
        running: false,
        detail: `The service container could not start: ${started.output || 'Docker returned an error.'}`,
        logs: started.output,
      };
    }
    const socketReady = await waitForSocket(socketPath, env.A_E_DEVELOPMENT_SERVICE_TIMEOUT_MS);
    if (!socketReady) {
      const logs = await this.logs(input.service.id);
      await this.stop(input.service.id);
      return {
        running: false,
        detail: 'The service did not create its private socket before the startup deadline.',
        logs,
      };
    }
    return { running: true, detail: 'The service created its private socket.', logs: '' };
  }

  async inspect(serviceId: string): Promise<{ running: boolean; detail: string }> {
    const result = await docker([
      'inspect',
      '--format',
      '{{.State.Running}} {{.State.Status}}',
      containerName(serviceId),
    ]);
    if (result.code !== 0) {
      return { running: false, detail: 'The service container is not present.' };
    }
    return {
      running: result.output.startsWith('true'),
      detail: result.output,
    };
  }

  async stop(serviceId: string): Promise<void> {
    await docker(['rm', '-f', containerName(serviceId)], 10_000);
  }

  async logs(serviceId: string, limit = 200): Promise<string> {
    const result = await docker(['logs', '--tail', String(limit), containerName(serviceId)], 5_000);
    return result.output;
  }

  async health(
    service: ServiceRecord,
    timeoutMs: number,
  ): Promise<{
    state: ServiceHealthState;
    httpStatus: number | null;
    latencyMs: number | null;
    detail: string;
  }> {
    if (!service.socketPath) {
      return {
        state: 'unavailable',
        httpStatus: null,
        latencyMs: null,
        detail: 'The service has no private socket.',
      };
    }
    const started = Date.now();
    try {
      const response = await requestPreviewSocket({
        socketPath: service.socketPath,
        path: '/health',
        timeoutMs,
        maxBytes: 256 * 1024,
        headers: { accept: 'application/json' },
      });
      const latencyMs = Date.now() - started;
      if (response.status < 200 || response.status >= 400) {
        return {
          state: 'unhealthy',
          httpStatus: response.status,
          latencyMs,
          detail: `The service health endpoint returned HTTP ${response.status}.`,
        };
      }
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(response.body.toString('utf8'));
      } catch {
        // A non-JSON health response is still a response, but not a verified healthy contract.
      }
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed as { status?: unknown }).status === 'ok'
      ) {
        return {
          state: 'healthy',
          httpStatus: response.status,
          latencyMs,
          detail: 'The service health check passed.',
        };
      }
      return {
        state: 'degraded',
        httpStatus: response.status,
        latencyMs,
        detail: 'The service responded but did not return the expected health JSON.',
      };
    } catch (error) {
      return {
        state: 'unavailable',
        httpStatus: null,
        latencyMs: Date.now() - started,
        detail: error instanceof Error ? error.message : 'The service health check failed.',
      };
    }
  }
}

let runtime: DockerServiceRuntime | null = null;

export function getServiceRuntime(): DockerServiceRuntime {
  runtime ??= new DockerServiceRuntime();
  return runtime;
}

export function resetServiceRuntimeForTests(): void {
  runtime = null;
}
