import type { ScaffoldFile, ScaffoldTemplate } from '../frameworks/types';

function packageJson(value: Record<string, unknown>): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

const REACT_MAIN = `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { formatTitle } from './format';
import './styles.css';

document.title = formatTitle('React + Vite');

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`;

const REACT_APP = `import { useState } from 'react';

export function App() {
  const [count, setCount] = useState(0);
  return (
    <main>
      <p className="eyebrow">A E development workspace</p>
      <h1>React + Vite is running.</h1>
      <p>This project was scaffolded with explicit, tested dependency versions.</p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Count: {count}
      </button>
    </main>
  );
}
`;

const REACT_FORMAT = `export function formatTitle(value: string): string {
  return value.trim().replace(/\\s+/g, ' ');
}
`;

const REACT_TEST = `import { describe, expect, it } from 'vitest';

import { formatTitle } from './format';

describe('formatTitle', () => {
  it('normalises whitespace', () => {
    expect(formatTitle('  React   Vite ')).toBe('React Vite');
  });
});
`;

const REACT_STYLES = `:root { color-scheme: dark; font-family: Inter, system-ui, sans-serif; background: #08080a; color: #f2f2f2; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
main { width: min(42rem, calc(100vw - 3rem)); padding: 2rem; border: 1px solid #2a2a2e; border-radius: 1.25rem; background: #111114; }
.eyebrow { color: #a8a8b0; font-size: .75rem; letter-spacing: .12em; text-transform: uppercase; }
button { min-height: 44px; border-radius: 999px; border: 1px solid #4b4b52; background: #1b1b20; color: inherit; padding: 0 1rem; }
`;

const VUE_APP = `<script setup lang="ts">
import { ref } from 'vue';
import { formatTitle } from './format';

const count = ref(0);
const title = formatTitle('Vue + Vite');
</script>

<template>
  <main>
    <p class="eyebrow">A E development workspace</p>
    <h1>{{ title }} is running.</h1>
    <p>This project was scaffolded with explicit, tested dependency versions.</p>
    <button type="button" @click="count += 1">Count: {{ count }}</button>
  </main>
</template>
`;

const VUE_MAIN = `import { createApp } from 'vue';

import App from './App.vue';
import { formatTitle } from './format';
import './styles.css';

document.title = formatTitle('Vue + Vite');
createApp(App).mount('#app');
`;

const VUE_TEST = `import { describe, expect, it } from 'vitest';

import { formatTitle } from './format';

describe('formatTitle', () => {
  it('normalises whitespace', () => {
    expect(formatTitle('  Vue   Vite ')).toBe('Vue Vite');
  });
});
`;

const SVELTE_APP = `<script lang="ts">
  import { formatTitle } from './format';
  let count = 0;
  const title = formatTitle('Svelte + Vite');
</script>

<main>
  <p class="eyebrow">A E development workspace</p>
  <h1>{title} is running.</h1>
  <p>This project was scaffolded with explicit, tested dependency versions.</p>
  <button type="button" on:click={() => (count += 1)}>Count: {count}</button>
</main>
`;

const SVELTE_MAIN = `import { mount } from 'svelte';

import App from './App.svelte';
import { formatTitle } from './format';
import './styles.css';

document.title = formatTitle('Svelte + Vite');
mount(App, { target: document.getElementById('app')! });
`;

const SVELTE_TEST = `import { describe, expect, it } from 'vitest';

import { formatTitle } from './format';

describe('formatTitle', () => {
  it('normalises whitespace', () => {
    expect(formatTitle('  Svelte   Vite ')).toBe('Svelte Vite');
  });
});
`;

const FORMAT = `export function formatTitle(value: string): string {
  return value.trim().replace(/\\s+/g, ' ');
}
`;

const VITE_INDEX = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>A E project</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`;

const REACT_VITE_CONFIG = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`;

const VUE_VITE_CONFIG = `import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
});
`;

const SVELTE_VITE_CONFIG = `import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
});
`;

const VITE_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "module": "ESNext",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "skipLibCheck": true,
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  },
  "include": ["src"]
}
`;

const NEXT_PAGE = `import { greeting } from './lib/greeting';

export default function Page() {
  return (
    <main>
      <p className="eyebrow">A E development workspace</p>
      <h1>{greeting('Next.js static export')}</h1>
      <p>This page is exported to out/index.html and served by the isolated preview runtime.</p>
    </main>
  );
}
`;

const NEXT_LAYOUT = `import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: 'A E Next.js project' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

const NEXT_GREETING = `export function greeting(name: string): string {
  return \`\${name.trim()} is running.\`;
}
`;

const NEXT_TEST = `import { describe, expect, it } from 'vitest';

import { greeting } from '../app/lib/greeting';

describe('greeting', () => {
  it('includes the project name', () => {
    expect(greeting(' Next.js ')).toBe('Next.js is running.');
  });
});
`;

const NEXT_CONFIG = `import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
};

export default nextConfig;
`;

const NEXT_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }]
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
`;

const EXPRESS_APP = `import express from 'express';
import { randomUUID } from 'node:crypto';

export function greeting(name: string): string {
  return \`Hello from \${name.trim()}.\`;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'ae-express-template', checkedAt: new Date().toISOString() });
  });
  app.get('/api/hello', (_request, response) => {
    response.json({ message: greeting('A E Express'), requestId: randomUUID() });
  });
  return app;
}
`;

const EXPRESS_SERVER = `import { createApp } from './app.js';

const app = createApp();
const socket = process.env.AE_SERVICE_SOCKET;
const port = Number(process.env.PORT ?? 3000);
if (socket) {
  app.listen(socket, () => process.stdout.write('express-ready\\n'));
} else {
  app.listen(port, () => process.stdout.write('express-ready\\n'));
}
`;

const EXPRESS_TEST = `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { greeting } from './app.js';

describe('greeting', () => {
  it('greets the service', () => {
    assert.equal(greeting(' A E '), 'Hello from A E.');
  });
});
`;

const EXPRESS_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts"]
}
`;

function readme(title: string, commands: { build: string; test: string; start?: string }): string {
  return `# ${title}

Generated by A E. Dependencies are pinned and installed only through an approval-gated, isolated installer.

## Commands

\`\`\`bash
${commands.build}
${commands.test}
${commands.start ? `${commands.start}\n` : ''}\`\`\`

## Notes

- Do not add production credentials to this project.
- The preview runtime serves built output only; it does not expose a development server.
`;
}

const COMMON_LIMITATIONS = [
  'Dependency installation is approval-gated and requires a configured package installer.',
  'The preview runtime does not provide a general-purpose shell or public port.',
];

export const SCAFFOLD_TEMPLATES: readonly ScaffoldTemplate[] = [
  {
    id: 'react-vite-ts',
    frameworkId: 'react-vite',
    displayName: 'React + Vite + TypeScript',
    description: 'Client-side React application built with Vite.',
    files: [
      {
        path: 'package.json',
        content: packageJson({
          name: 'ae-react-vite-app',
          private: true,
          version: '0.0.0',
          type: 'module',
          scripts: { build: 'vite build', test: 'vitest run', typecheck: 'tsc --noEmit' },
          dependencies: { react: '19.3.1', 'react-dom': '19.3.1' },
          devDependencies: {
            '@types/react': '19.3.3',
            '@types/react-dom': '19.3.0',
            '@vitejs/plugin-react': '6.3.1',
            typescript: '7.0.2',
            vite: '8.4.2',
            vitest: '5.1.2',
          },
        }),
      },
      { path: 'index.html', content: VITE_INDEX.replace('/src/main.ts', '/src/main.tsx') },
      { path: 'vite.config.ts', content: REACT_VITE_CONFIG },
      { path: 'tsconfig.json', content: VITE_TSCONFIG },
      { path: 'src/main.tsx', content: REACT_MAIN },
      { path: 'src/App.tsx', content: REACT_APP },
      { path: 'src/format.ts', content: REACT_FORMAT },
      { path: 'src/format.test.ts', content: REACT_TEST },
      { path: 'src/styles.css', content: REACT_STYLES },
      {
        path: 'README.md',
        content: readme('React + Vite', { build: 'npm run build', test: 'npm run test' }),
      },
    ],
    startCommand: 'Static preview from dist',
    buildCommand: 'npm run build',
    testCommand: 'npm run test',
    readme: 'React + Vite template',
    limitations: COMMON_LIMITATIONS,
  },
  {
    id: 'vue-vite-ts',
    frameworkId: 'vue-vite',
    displayName: 'Vue + Vite + TypeScript',
    description: 'Client-side Vue application built with Vite.',
    files: [
      {
        path: 'package.json',
        content: packageJson({
          name: 'ae-vue-vite-app',
          private: true,
          version: '0.0.0',
          type: 'module',
          scripts: { build: 'vite build', test: 'vitest run', typecheck: 'vue-tsc --noEmit' },
          dependencies: { vue: '3.5.47' },
          devDependencies: {
            '@vitejs/plugin-vue': '6.1.1',
            typescript: '7.0.2',
            vite: '8.4.2',
            vitest: '5.1.2',
            'vue-tsc': '3.4.1',
          },
        }),
      },
      { path: 'index.html', content: VITE_INDEX },
      { path: 'vite.config.ts', content: VUE_VITE_CONFIG },
      { path: 'tsconfig.json', content: VITE_TSCONFIG },
      { path: 'src/main.ts', content: VUE_MAIN },
      { path: 'src/App.vue', content: VUE_APP },
      { path: 'src/format.ts', content: FORMAT },
      { path: 'src/format.test.ts', content: VUE_TEST },
      { path: 'src/styles.css', content: REACT_STYLES },
      { path: 'src/env.d.ts', content: '/// <reference types="vite/client" />\n' },
      {
        path: 'README.md',
        content: readme('Vue + Vite', { build: 'npm run build', test: 'npm run test' }),
      },
    ],
    startCommand: 'Static preview from dist',
    buildCommand: 'npm run build',
    testCommand: 'npm run test',
    readme: 'Vue + Vite template',
    limitations: COMMON_LIMITATIONS,
  },
  {
    id: 'svelte-vite-ts',
    frameworkId: 'svelte-vite',
    displayName: 'Svelte + Vite + TypeScript',
    description: 'Client-side Svelte application built with Vite.',
    files: [
      {
        path: 'package.json',
        content: packageJson({
          name: 'ae-svelte-vite-app',
          private: true,
          version: '0.0.0',
          type: 'module',
          scripts: {
            build: 'vite build',
            test: 'vitest run',
            typecheck: 'svelte-check --tsconfig ./tsconfig.json',
          },
          dependencies: { svelte: '5.60.2' },
          devDependencies: {
            '@sveltejs/vite-plugin-svelte': '7.3.3',
            'svelte-check': '4.7.9',
            typescript: '6.0.3',
            vite: '8.4.2',
            vitest: '5.1.2',
          },
        }),
      },
      { path: 'index.html', content: VITE_INDEX },
      { path: 'vite.config.ts', content: SVELTE_VITE_CONFIG },
      { path: 'tsconfig.json', content: VITE_TSCONFIG },
      { path: 'src/main.ts', content: SVELTE_MAIN },
      { path: 'src/App.svelte', content: SVELTE_APP },
      { path: 'src/format.ts', content: FORMAT },
      { path: 'src/format.test.ts', content: SVELTE_TEST },
      { path: 'src/styles.css', content: REACT_STYLES },
      {
        path: 'src/vite-env.d.ts',
        content: '/// <reference types="svelte" />\n/// <reference types="vite/client" />\n',
      },
      {
        path: 'README.md',
        content: readme('Svelte + Vite', { build: 'npm run build', test: 'npm run test' }),
      },
    ],
    startCommand: 'Static preview from dist',
    buildCommand: 'npm run build',
    testCommand: 'npm run test',
    readme: 'Svelte + Vite template',
    limitations: COMMON_LIMITATIONS,
  },
  {
    id: 'next-static-ts',
    frameworkId: 'next-static',
    displayName: 'Next.js static export + TypeScript',
    description: 'Next.js App Router project configured for static export.',
    files: [
      {
        path: 'package.json',
        content: packageJson({
          name: 'ae-next-static-app',
          private: true,
          version: '0.0.0',
          scripts: { build: 'next build', test: 'vitest run', typecheck: 'tsc --noEmit' },
          dependencies: { next: '16.5.1', react: '19.3.1', 'react-dom': '19.3.1' },
          devDependencies: {
            '@types/node': '26.6.11',
            '@types/react': '19.3.3',
            '@types/react-dom': '19.3.0',
            typescript: '7.0.2',
            vitest: '5.1.2',
          },
        }),
      },
      { path: 'next.config.ts', content: NEXT_CONFIG },
      { path: 'tsconfig.json', content: NEXT_TSCONFIG },
      { path: 'app/layout.tsx', content: NEXT_LAYOUT },
      { path: 'app/page.tsx', content: NEXT_PAGE },
      { path: 'app/lib/greeting.ts', content: NEXT_GREETING },
      { path: 'app/globals.css', content: REACT_STYLES },
      { path: 'tests/greeting.test.ts', content: NEXT_TEST },
      {
        path: 'README.md',
        content: readme('Next.js static export', { build: 'npm run build', test: 'npm run test' }),
      },
    ],
    startCommand: 'Static preview from out',
    buildCommand: 'npm run build',
    testCommand: 'npm run test',
    readme: 'Next.js static export template',
    limitations: [
      'Server rendering, route handlers and next start are not supported.',
      ...COMMON_LIMITATIONS,
    ],
  },
  {
    id: 'express-ts',
    frameworkId: 'express-ts',
    displayName: 'Node.js + Express + TypeScript',
    description: 'Isolated Express API service listening on a private Unix socket.',
    files: [
      {
        path: 'package.json',
        content: packageJson({
          name: 'ae-express-service',
          private: true,
          version: '0.0.0',
          type: 'module',
          scripts: {
            build: 'tsc -p tsconfig.json',
            test: 'node --test dist/server.test.js',
            typecheck: 'tsc --noEmit',
          },
          dependencies: { express: '5.3.0' },
          devDependencies: {
            '@types/express': '5.0.6',
            '@types/node': '26.6.11',
            typescript: '7.0.2',
          },
        }),
      },
      { path: 'src/app.ts', content: EXPRESS_APP },
      { path: 'src/server.ts', content: EXPRESS_SERVER },
      { path: 'src/server.test.ts', content: EXPRESS_TEST },
      { path: 'tsconfig.json', content: EXPRESS_TSCONFIG },
      {
        path: 'README.md',
        content: readme('Express API', {
          build: 'npm run build',
          test: 'npm run test',
          start: 'node dist/server.js',
        }),
      },
    ],
    startCommand: 'node dist/server.js',
    buildCommand: 'npm run build',
    testCommand: 'npm run test',
    readme: 'Express TypeScript template',
    limitations: [
      'The service is exposed only through an owner-scoped Unix socket proxy.',
      'Only GET and HEAD requests are proxied in the current preview runtime.',
    ],
  },
];

export function scaffoldTemplate(id: string): ScaffoldTemplate | null {
  return SCAFFOLD_TEMPLATES.find((template) => template.id === id) ?? null;
}

export function templateCatalogue(): Array<Omit<ScaffoldTemplate, 'files'>> {
  return SCAFFOLD_TEMPLATES.map(({ files: _files, ...template }) => template);
}

export function templateFiles(template: ScaffoldTemplate): ScaffoldFile[] {
  return template.files.map((file) => ({ ...file }));
}
