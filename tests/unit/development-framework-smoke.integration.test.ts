import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { getDependencyInstaller } from '@/lib/modules/development/dependencies/installer';
import { SCAFFOLD_TEMPLATES } from '@/lib/modules/development/projects/scaffolding';

const enabled = process.env.A_E_FRAMEWORK_SMOKE === '1';

function docker(
  args: string[],
  timeoutMs = 300_000,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      env: {
        ...process.env,
        DOCKER_HOST: process.env.A_E_DEVELOPMENT_DOCKER_HOST ?? 'unix:///tmp/ae-docker.sock',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, output: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output: output.slice(-16_000) });
    });
  });
}

async function writeTemplate(root: string, templateId: string): Promise<void> {
  const template = SCAFFOLD_TEMPLATES.find((entry) => entry.id === templateId);
  if (!template) throw new Error(`Missing template ${templateId}`);
  for (const file of template.files) {
    const target = path.join(root, file.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
}

const cases = [
  { id: 'react-vite-ts', output: 'dist', test: true },
  { id: 'vue-vite-ts', output: 'dist', test: true },
  { id: 'svelte-vite-ts', output: 'dist', test: true },
  { id: 'next-static-ts', output: 'out', test: true },
  { id: 'express-ts', output: 'dist', test: true },
];

describe.skipIf(!enabled)('real framework smoke', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  for (const testCase of cases) {
    it(`installs, builds and tests ${testCase.id}`, async () => {
      const root = await mkdtemp(path.join(tmpdir(), `ae-smoke-${testCase.id}-`));
      roots.push(root);
      await writeTemplate(root, testCase.id);
      const installed = await getDependencyInstaller().install({
        workspaceRoot: root,
        projectPath: '.',
        processId: `smoke-${testCase.id}`,
        registry: 'https://registry.npmjs.org',
      });
      expect(installed.exitCode, installed.stderr.slice(-4_000)).toBe(0);
      const uid = process.getuid?.() ?? 1000;
      const gid = process.getgid?.() ?? 1000;
      const build = await docker([
        'run',
        '--rm',
        '--network',
        'none',
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--user',
        `${uid}:${gid}`,
        '--tmpfs',
        '/tmp:rw,nosuid,nodev,size=256m',
        '--volume',
        `${root}:/workspace:rw`,
        '--workdir',
        '/workspace',
        '--env',
        'HOME=/tmp',
        process.env.A_E_DEVELOPMENT_IMAGE ?? 'node:24-alpine',
        'npm',
        'run',
        'build',
      ]);
      expect(build.code, build.output).toBe(0);
      const output = await stat(path.join(root, testCase.output));
      expect(output.isDirectory()).toBe(true);
      if (testCase.test) {
        const tests = await docker([
          'run',
          '--rm',
          '--network',
          'none',
          '--read-only',
          '--cap-drop',
          'ALL',
          '--security-opt',
          'no-new-privileges',
          '--user',
          `${uid}:${gid}`,
          '--tmpfs',
          '/tmp:rw,nosuid,nodev,size=256m',
          '--volume',
          `${root}:/workspace:rw`,
          '--workdir',
          '/workspace',
          '--env',
          'HOME=/tmp',
          process.env.A_E_DEVELOPMENT_IMAGE ?? 'node:24-alpine',
          'npm',
          'test',
        ]);
        expect(tests.code, tests.output).toBe(0);
      }
    }, 600_000);
  }
});
