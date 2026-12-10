import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { ConfigurationError } from '@/lib/platform/errors';
import { getServerEnv } from '@/lib/platform/env';

const OUTPUT_LIMIT = 64 * 1024;
const ALLOWED_REGISTRY = 'https://registry.npmjs.org';

export interface DependencyInstallerStatus {
  state: 'ready' | 'blocked';
  detail: string;
  network: 'host' | 'none';
  registry: string;
  image: string;
}

export interface DependencyInstallResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  lockfileHash: string | null;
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

function append(current: string, chunk: Buffer): string {
  const next = current + chunk.toString('utf8');
  return Buffer.byteLength(next, 'utf8') <= OUTPUT_LIMIT
    ? next
    : Buffer.from(next, 'utf8').subarray(0, OUTPUT_LIMIT).toString('utf8');
}

async function docker(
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
      resolve({ code, output: output.trim().slice(0, 500) });
    });
  });
}

function safeMount(value: string): void {
  if (!path.isAbsolute(value) || /[\n\r,:]/.test(value)) {
    throw new ConfigurationError('The dependency installation mount path is not safe.');
  }
}

function hashFile(value: string): Promise<string | null> {
  return readFile(value)
    .then((buffer) => createHash('sha256').update(buffer).digest('hex'))
    .catch(() => null);
}

export class DependencyInstaller {
  async status(): Promise<DependencyInstallerStatus> {
    const env = getServerEnv();
    const network = env.A_E_DEPENDENCY_NETWORK;
    const registry = env.A_E_DEPENDENCY_REGISTRY;
    if (network !== 'host') {
      return {
        state: 'blocked',
        detail:
          'Dependency installation is disabled. No isolated package-registry network boundary is configured, so A E will not install packages.',
        network,
        registry,
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    if (registry !== ALLOWED_REGISTRY) {
      return {
        state: 'blocked',
        detail: `The configured dependency registry “${registry}” is not on the allowlist.`,
        network,
        registry,
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    if (env.NODE_ENV === 'production' && !env.A_E_DEVELOPMENT_DOCKER_HOST) {
      return {
        state: 'blocked',
        detail:
          'Production dependency installation requires an explicitly configured restricted Docker socket.',
        network,
        registry,
        image: env.A_E_DEVELOPMENT_IMAGE,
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
              'The configured Docker socket is world-writable; dependency installation is refused.',
            network,
            registry,
            image: env.A_E_DEVELOPMENT_IMAGE,
          };
        }
      } catch {
        return {
          state: 'blocked',
          detail: 'The configured Docker socket is not accessible.',
          network,
          registry,
          image: env.A_E_DEVELOPMENT_IMAGE,
        };
      }
    }
    const version = await docker(['version', '--format', '{{.Server.Version}}'], 3_000);
    if (version.code !== 0) {
      return {
        state: 'blocked',
        detail: 'Docker is unavailable; dependency installation will not run on the host.',
        network,
        registry,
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
        network,
        registry,
        image: env.A_E_DEVELOPMENT_IMAGE,
      };
    }
    return {
      state: 'ready',
      detail:
        'Dependency installation is enabled through a Docker container with lifecycle scripts disabled, an allowlisted npm registry and explicit resource limits.',
      network,
      registry,
      image: env.A_E_DEVELOPMENT_IMAGE,
    };
  }

  async install(input: {
    workspaceRoot: string;
    projectPath: string;
    processId: string;
    registry: string;
  }): Promise<DependencyInstallResult> {
    safeMount(input.workspaceRoot);
    if (input.registry !== ALLOWED_REGISTRY) {
      throw new ConfigurationError('The dependency registry is not allowlisted.');
    }
    if (input.projectPath.includes('..') || path.isAbsolute(input.projectPath)) {
      throw new ConfigurationError('The project path is not safe.');
    }
    const env = getServerEnv();
    const status = await this.status();
    if (status.state !== 'ready') throw new ConfigurationError(status.detail);
    const containerName = `ae-deps-${input.processId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
    const uid = typeof process.getuid === 'function' ? process.getuid() : 10001;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 10001;
    const workdir = input.projectPath === '.' ? '/workspace' : `/workspace/${input.projectPath}`;
    const args = [
      'run',
      '--rm',
      '--name',
      containerName,
      '--label',
      `ae.dependency-install=${input.processId}`,
      '--network',
      'host',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--pids-limit',
      String(env.A_E_DEPENDENCY_PIDS_LIMIT),
      '--memory',
      `${env.A_E_DEPENDENCY_MEMORY_MB}m`,
      '--cpus',
      String(env.A_E_DEPENDENCY_CPUS),
      '--user',
      `${uid}:${gid}`,
      '--tmpfs',
      `/tmp:rw,nosuid,nodev,size=${Math.min(env.A_E_DEPENDENCY_DISK_MB, 512)}m`,
      '--volume',
      `${input.workspaceRoot}:/workspace:rw`,
      '--workdir',
      workdir,
      '--env',
      'HOME=/tmp',
      '--env',
      'npm_config_cache=/tmp/npm-cache',
      '--env',
      'CI=true',
      env.A_E_DEVELOPMENT_IMAGE,
      'npm',
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--registry',
      input.registry,
    ];

    const result = await new Promise<DependencyInstallResult>((resolve) => {
      const child = spawn('docker', args, {
        env: dockerEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
        void docker(['rm', '-f', containerName], 3_000);
      }, env.A_E_DEPENDENCY_TIMEOUT_MS);
      child.stdout.on('data', (chunk: Buffer) => {
        stdout = append(stdout, chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = append(stderr, chunk);
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        resolve({
          exitCode: null,
          stdout,
          stderr: `${stderr}${error.message}`,
          timedOut,
          lockfileHash: null,
        });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          exitCode: code,
          stdout,
          stderr,
          timedOut,
          lockfileHash: null,
        });
      });
    });
    const lockfile = path.join(input.workspaceRoot, input.projectPath, 'package-lock.json');
    return { ...result, lockfileHash: await hashFile(lockfile) };
  }
}

let installer: DependencyInstaller | null = null;

export function getDependencyInstaller(): DependencyInstaller {
  installer ??= new DependencyInstaller();
  return installer;
}

export function resetDependencyInstallerForTests(): void {
  installer = null;
}
