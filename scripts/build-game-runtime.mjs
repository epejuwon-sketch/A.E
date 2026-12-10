import { mkdir, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { build } from 'esbuild';

const outfile = 'public/game-runtime/ae-game-runtime.js';

await mkdir(dirname(outfile), { recursive: true });
await build({
  entryPoints: ['src/game-runtime/entry.ts'],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  sourcemap: false,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

const output = await stat(outfile);
console.log(`Game runtime built: ${outfile} (${Math.round(output.size / 1024)} KiB)`);
