import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { inspectProject } from '@/lib/modules/development/frameworks/detector';

let root: string;

async function write(relative: string, content: string): Promise<void> {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
}

async function reactProject(version = '19.3.1'): Promise<void> {
  await write(
    'package.json',
    JSON.stringify({
      name: 'react-demo',
      dependencies: { react: version, 'react-dom': '19.3.1' },
      devDependencies: { vite: '8.4.2', typescript: '7.0.2' },
      scripts: { build: 'vite build', test: 'vitest run' },
    }),
  );
  await write('index.html', '<div id="root"></div>');
  await write('src/main.tsx', 'export {};');
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'ae-frameworks-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('framework detection', () => {
  it('detects a supported React + Vite project without executing scripts', async () => {
    await reactProject();
    const inspection = await inspectProject('workspace', root);
    expect(inspection.selected?.id).toBe('react-vite');
    expect(inspection.selected?.version).toBe('19.3.1');
    expect(inspection.scripts.build).toBe('vite build');
    expect(inspection.entryPoints).toContain('src/main.tsx');
  });

  it('detects Vue and Svelte projects from manifests and files', async () => {
    await write(
      'package.json',
      JSON.stringify({
        dependencies: { vue: '3.5.47' },
        devDependencies: { vite: '8.4.2', typescript: '7.0.2' },
        scripts: { build: 'vite build' },
      }),
    );
    await write('index.html', '<div id="app"></div>');
    await write('src/main.ts', 'export {};');
    expect((await inspectProject('vue', root)).selected?.id).toBe('vue-vite');

    await write(
      'package.json',
      JSON.stringify({
        dependencies: { svelte: '5.60.2' },
        devDependencies: { vite: '8.4.2', typescript: '7.0.2' },
        scripts: { build: 'vite build' },
      }),
    );
    expect((await inspectProject('svelte', root)).selected?.id).toBe('svelte-vite');
  });

  it('requires output: export before treating Next.js as a supported static project', async () => {
    await write(
      'package.json',
      JSON.stringify({
        dependencies: { next: '16.5.1', react: '19.3.1', 'react-dom': '19.3.1' },
        scripts: { build: 'next build', start: 'next start' },
      }),
    );
    await write('next.config.ts', 'export default {};');
    await write('app/page.tsx', 'export default function Page() { return null; }');
    const server = await inspectProject('next-server', root);
    expect(server.selected).toBeNull();
    expect(server.detected.map((entry) => entry.id)).toContain('next-server');

    await write('next.config.ts', "export default { output: 'export' };");
    const staticExport = await inspectProject('next-static', root);
    expect(staticExport.selected?.id).toBe('next-static');
  });

  it('detects Express TypeScript services', async () => {
    await write(
      'package.json',
      JSON.stringify({
        dependencies: { express: '5.3.0' },
        devDependencies: { typescript: '7.0.2' },
        scripts: { build: 'tsc', start: 'node dist/server.js' },
      }),
    );
    await write('src/server.ts', 'export {};');
    await write('tsconfig.json', '{}');
    expect((await inspectProject('express', root)).selected?.id).toBe('express-ts');
  });

  it('reports conflicting supported frameworks instead of choosing arbitrarily', async () => {
    await reactProject();
    await write(
      'package.json',
      JSON.stringify({
        dependencies: { react: '19.3.1', 'react-dom': '19.3.1', vue: '3.5.47' },
        devDependencies: { vite: '8.4.2', typescript: '7.0.2' },
        scripts: { build: 'vite build' },
      }),
    );
    const inspection = await inspectProject('conflict', root);
    expect(inspection.selected).toBeNull();
    expect(inspection.conflicts.some((conflict) => conflict.kind === 'framework')).toBe(true);
  });

  it('reports unsupported versions and malformed manifests honestly', async () => {
    await reactProject('18.2.0');
    const unsupported = await inspectProject('old-react', root);
    expect(unsupported.selected).toBeNull();
    expect(unsupported.conflicts.some((conflict) => conflict.kind === 'version')).toBe(true);

    await write('package.json', '{not-json');
    const malformed = await inspectProject('malformed', root);
    expect(malformed.selected).toBeNull();
    expect(
      malformed.conflicts.some((conflict) => conflict.message.includes('could not be parsed')),
    ).toBe(true);
  });

  it('reports environment variable names without exposing values', async () => {
    await reactProject();
    await write('.env.example', 'VITE_API_URL=https://example.test\nSECRET_TOKEN=super-secret\n');
    const inspection = await inspectProject('env', root);
    expect(inspection.envKeys).toEqual(['SECRET_TOKEN', 'VITE_API_URL']);
    expect(JSON.stringify(inspection)).not.toContain('super-secret');
  });

  it('reports monorepo ambiguity without executing nested scripts', async () => {
    await reactProject();
    await write('server/package.json', JSON.stringify({ dependencies: { express: '5.3.0' } }));
    const inspection = await inspectProject('monorepo', root);
    expect(inspection.notes.some((note) => note.includes('Multiple package manifests'))).toBe(true);
    expect(inspection.conflicts.some((conflict) => conflict.kind === 'monorepo')).toBe(true);
  });
});
