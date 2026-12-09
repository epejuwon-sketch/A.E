import { describe, expect, it } from 'vitest';

import {
  SCAFFOLD_TEMPLATES,
  scaffoldTemplate,
  templateCatalogue,
} from '@/lib/modules/development/projects/scaffolding';

describe('project scaffolding catalogue', () => {
  it('exposes only the documented supported templates', () => {
    expect(templateCatalogue().map((template) => template.id)).toEqual([
      'react-vite-ts',
      'vue-vite-ts',
      'svelte-vite-ts',
      'next-static-ts',
      'express-ts',
    ]);
  });

  it('gives every template explicit versions, scripts and a README', () => {
    for (const template of SCAFFOLD_TEMPLATES) {
      const packageFile = template.files.find((file) => file.path === 'package.json');
      expect(packageFile).toBeDefined();
      const manifest = JSON.parse(packageFile!.content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      const versions = { ...manifest.dependencies, ...manifest.devDependencies };
      expect(Object.keys(versions).length).toBeGreaterThan(0);
      expect(Object.values(versions).every((version) => /^\d+\.\d+\.\d+$/.test(version))).toBe(
        true,
      );
      expect(manifest.scripts?.build).toBeTruthy();
      expect(manifest.scripts?.test).toBeTruthy();
      expect(template.files.some((file) => file.path === 'README.md')).toBe(true);
      expect(JSON.stringify(template.files)).not.toMatch(/api[_-]?key|secret|password/i);
    }
  });

  it('keeps Next.js on static export and Express on a Unix socket', () => {
    const next = scaffoldTemplate('next-static-ts');
    expect(next?.files.find((file) => file.path === 'next.config.ts')?.content).toContain(
      "output: 'export'",
    );
    const express = scaffoldTemplate('express-ts');
    expect(express?.files.find((file) => file.path === 'src/server.ts')?.content).toContain(
      'AE_SERVICE_SOCKET',
    );
    expect(express?.files.find((file) => file.path === 'src/app.ts')?.content).toContain(
      "app.get('/health'",
    );
  });

  it('mounts the React template on the element the HTML actually contains', () => {
    const react = scaffoldTemplate('react-vite-ts');
    const main = react?.files.find((file) => file.path === 'src/main.tsx')?.content ?? '';
    const html = react?.files.find((file) => file.path === 'index.html')?.content ?? '';
    expect(html).toContain('id="app"');
    expect(main).toContain("getElementById('app')");
  });

  it('returns no template for an unknown id', () => {
    expect(scaffoldTemplate('unknown')).toBeNull();
  });
});
