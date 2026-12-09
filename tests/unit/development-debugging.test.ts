import { describe, expect, it } from 'vitest';

import {
  normalizeDiagnostics,
  parseStackFrames,
} from '@/lib/modules/development/debugging/diagnostics';

describe('development diagnostics', () => {
  it('classifies TypeScript errors and extracts file and line evidence', () => {
    const diagnostic = normalizeDiagnostics({
      source: 'development.process',
      stderr: "src/App.tsx(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    });
    expect(diagnostic.category).toBe('typescript');
    const evidence = diagnostic.evidence[0]!;
    expect(evidence.file).toBe('src/App.tsx');
    expect(evidence.line).toBe(12);
    expect(evidence.code).toBe('2322');
    expect(diagnostic.verified).toBe(false);
  });

  it('parses stack frames and classifies runtime errors', () => {
    const diagnostic = normalizeDiagnostics({
      source: 'development.service',
      stderr:
        'TypeError: cannot read properties of undefined\n    at handler (/workspace/dist/server.js:42:9)',
    });
    expect(diagnostic.category).toBe('runtime');
    expect(diagnostic.evidence[0]!.frames[0]).toMatchObject({
      functionName: 'handler',
      file: '/workspace/dist/server.js',
      line: 42,
      column: 9,
    });
  });

  it('classifies dependency, network and asset failures', () => {
    expect(
      normalizeDiagnostics({ source: 'install', stderr: 'npm ERR! ERESOLVE unable to resolve' })
        .category,
    ).toBe('dependency');
    expect(
      normalizeDiagnostics({ source: 'service', stderr: 'Error: connect ECONNREFUSED 127.0.0.1' })
        .category,
    ).toBe('network');
    expect(
      normalizeDiagnostics({ source: 'browser', message: 'Failed to load resource: 404' }).category,
    ).toBe('asset');
  });

  it('returns only parsed frames and never invents a frame', () => {
    expect(parseStackFrames('no stack here')).toEqual([]);
  });
});
