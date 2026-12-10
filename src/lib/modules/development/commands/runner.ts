import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';

import { ConfigurationError } from '@/lib/platform/errors';
import { getServerEnv } from '@/lib/platform/env';

import type { CommandRunnerStatus } from '../types';

const OUTPUT_LIMIT = 64 * 1024;

export interface CommandRunRequest {
  processId: string;
  workspaceRoot: string;
  executable: string;
  args: string[];
  workdir?: string;
  timeoutMs: number;
  memoryMb: number;
  cpuLimit: number;
}

export interface CommandRunResult {
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  cancelled: boolean;
  errorCode: string | null;
  errorDetail: string | null;
}

export interface RunningCommand {
  result: Promise<CommandRunResult>;
  cancel(): Promise<void>;
}

export interface CommandRunner {
  status(): Promise<CommandRunnerStatus>;
  start(request: CommandRunRequest): Promise<RunningCommand>;
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env = getServerEnv();
  const host = env.A_E_DEVELOPMENT_DOCKER_HOST;
  return {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    ...(host ? { DOCKER_HOST: host } : {}),
  };
}

function appendOutput(current: string, chunk: Buffer): { value: string; truncated: boolean } {
  const next = current + chunk.toString('utf8');
  if (Buffer.byteLength(next, 'utf8') <= OUTPUT_LIMIT) {
    return { value: next, truncated: false };
  }
  return {
    value: Buffer.from(next, 'utf8').subarray(0, OUTPUT_LIMIT).toString('utf8'),
    truncated: true,
  };
}

function runQuick(
  args: string[],
  timeoutMs = 3_000,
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
      resolve({ code, output: output.trim().slice(0, 500) });
    });
  });
}

export class DockerCommandRunner implements CommandRunner {
  async status(): Promise<CommandRunnerStatus> {
    const env = getServerEnv();
    const image = env.A_E_DEVELOPMENT_IMAGE;
    const isolation = [
      'docker',
      'network:none',
      'read-only-root',
      'cap-drop:ALL',
      'no-new-privileges',
      'pids-limit',
      'memory-limit',
      'cpu-limit',
      'workspace-only-mount',
    ];
    if (env.NODE_ENV === 'production' && !env.A_E_DEVELOPMENT_DOCKER_HOST) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail:
          'Production command execution requires an explicitly configured restricted Docker socket. A E will not use the default unrestricted socket.',
        image,
        network: 'none',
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
            provider: 'docker',
            detail:
              'The configured Docker socket is world-writable. Use a rootless or group-restricted broker socket.',
            image,
            network: 'none',
            isolation,
          };
        }
      } catch {
        return {
          state: 'blocked',
          provider: 'docker',
          detail: 'The configured Docker socket does not exist or is not accessible.',
          image,
          network: 'none',
          isolation,
        };
      }
    }
    const version = await runQuick(['version', '--format', '{{.Server.Version}}']);
    if (version.code !== 0) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail:
          'Docker isolation is unavailable. A E will not run development commands on the host. Start Docker or configure A_E_DEVELOPMENT_DOCKER_HOST.',
        image,
        network: 'none',
        isolation,
      };
    }
    const inspected = await runQuick(['image', 'inspect', image, '--format', '{{.Id}}']);
    if (inspected.code !== 0) {
      return {
        state: 'blocked',
        provider: 'docker',
        detail: `Docker is reachable but the configured image “${image}” is not present. Pull it before running commands.`,
        image,
        network: 'none',
        isolation,
      };
    }
    return {
      state: 'ready',
      provider: 'docker',
      detail: `Docker isolation is ready with image “${image}”. Commands run with no network, a read-only root, dropped capabilities and workspace-only storage.`,
      image,
      network: 'none',
      isolation,
    };
  }

  async start(request: CommandRunRequest): Promise<RunningCommand> {
    const env = getServerEnv();
    const status = await this.status();
    if (status.state !== 'ready') throw new ConfigurationError(status.detail);
    if (!request.workspaceRoot || /[\n\r,:]/.test(request.workspaceRoot)) {
      throw new ConfigurationError('The workspace mount path is not safe for Docker.');
    }

    const workdir = request.workdir?.replaceAll('\\', '/') ?? '';
    if (
      workdir.length > 200 ||
      workdir.startsWith('/') ||
      workdir.split('/').some((part) => part === '..' || part === '.')
    ) {
      throw new ConfigurationError('The command working directory is not safe for Docker.');
    }
    const containerName = `ae-dev-${request.processId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
    const uid = typeof process.getuid === 'function' ? process.getuid() : 10001;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 10001;
    const args = [
      'run',
      '--rm',
      '--name',
      containerName,
      '--label',
      `ae.process=${request.processId}`,
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      '128',
      '--memory',
      `${Math.max(64, request.memoryMb)}m`,
      '--cpus',
      String(Math.max(0.1, request.cpuLimit)),
      '--user',
      `${uid}:${gid}`,
      '--tmpfs',
      '/tmp:rw,nosuid,nodev,size=128m',
      '--volume',
      `${request.workspaceRoot}:/workspace:rw`,
      '--workdir',
      workdir ? `/workspace/${workdir}` : '/workspace',
      '--env',
      'HOME=/tmp',
      '--env',
      'npm_config_cache=/tmp/npm-cache',
      '--env',
      'CI=true',
      env.A_E_DEVELOPMENT_IMAGE,
      request.executable,
      ...request.args,
    ];

    const removeContainer = async (name: string): Promise<void> => {
      await runQuick(['rm', '-f', name], 3_000);
    };

    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    const child = spawn('docker', args, {
      env: dockerEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      detached: false,
    });

    const timer = setTimeout(
      () => {
        timedOut = true;
        child.kill('SIGKILL');
        void removeContainer(containerName);
      },
      Math.max(1_000, request.timeoutMs),
    );

    child.stdout.on('data', (chunk: Buffer) => {
      const appended = appendOutput(stdout, chunk);
      stdout = appended.value;
      stdoutTruncated ||= appended.truncated;
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const appended = appendOutput(stderr, chunk);
      stderr = appended.value;
      stderrTruncated ||= appended.truncated;
    });

    const result = new Promise<CommandRunResult>((resolve) => {
      const finish = (value: CommandRunResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      child.on('error', (error) => {
        finish({
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          exitCode: null,
          signal: null,
          timedOut,
          cancelled,
          errorCode: 'runner_unavailable',
          errorDetail: error.message,
        });
      });
      child.on('close', (code, signal) => {
        finish({
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          exitCode: code,
          signal,
          timedOut,
          cancelled,
          errorCode: timedOut || cancelled ? null : code === 0 ? null : 'command_failed',
          errorDetail:
            timedOut || cancelled
              ? null
              : code === 0
                ? null
                : `The command exited with code ${code ?? 'unknown'}.`,
        });
      });
    });

    return {
      result,
      async cancel() {
        cancelled = true;
        child.kill('SIGKILL');
        await removeContainer(containerName);
      },
    };
  }
}

let runner: CommandRunner | null = null;

export function getCommandRunner(): CommandRunner {
  runner ??= new DockerCommandRunner();
  return runner;
}

export function resetCommandRunnerForTests(): void {
  runner = null;
}
