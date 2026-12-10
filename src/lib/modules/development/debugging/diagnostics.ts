import { getDefaultProvider } from '@/lib/modules/intelligence';

export type DiagnosticCategory =
  | 'build'
  | 'typescript'
  | 'lint'
  | 'runtime'
  | 'network'
  | 'dependency'
  | 'database'
  | 'asset'
  | 'console'
  | 'health'
  | 'unknown';

export interface StackFrame {
  functionName: string | null;
  file: string | null;
  line: number | null;
  column: number | null;
}

export interface DiagnosticEvidence {
  source: string;
  message: string;
  category: DiagnosticCategory;
  file: string | null;
  line: number | null;
  column: number | null;
  code: string | null;
  frames: StackFrame[];
}

export interface DiagnosticResult {
  summary: string;
  category: DiagnosticCategory;
  severity: 'info' | 'warning' | 'error' | 'critical';
  observed: string[];
  evidence: DiagnosticEvidence[];
  likelyCauses: string[];
  suggestedFixes: string[];
  verified: false;
}

const TS_ERROR = /\b(?:error\s+)?TS(\d{4})\b|error\s+TS(\d{4})/;
const FILE_LINE =
  /(?:^|\s)([A-Za-z0-9_./@-]+\.(?:tsx?|jsx?|vue|svelte|css|json))[:(](\d+)(?::(\d+))?/;

function categoryFor(source: string, message: string): DiagnosticCategory {
  const text = `${source} ${message}`.toLowerCase();
  if (TS_ERROR.test(message) || text.includes('typescript')) return 'typescript';
  if (text.includes('eslint') || text.includes('lint')) return 'lint';
  if (text.includes('npm err') || text.includes('eresolve') || text.includes('dependency')) {
    return 'dependency';
  }
  if (
    text.includes('econnrefused') ||
    text.includes('enotfound') ||
    text.includes('fetch failed')
  ) {
    return 'network';
  }
  if (text.includes('sqlite') || text.includes('database') || text.includes('postgres')) {
    return 'database';
  }
  if (text.includes('404') || text.includes('asset') || text.includes('failed to load resource')) {
    return 'asset';
  }
  if (text.includes('health')) return 'health';
  if (text.includes('console')) return 'console';
  if (text.includes('vite') || text.includes('next') || text.includes('build')) return 'build';
  if (text.includes('typeerror') || text.includes('referenceerror') || text.includes('exception')) {
    return 'runtime';
  }
  return 'unknown';
}

export function parseStackFrames(text: string): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*at\s+(?:(.+?)\s+\()?([^()\s]+):(\d+):(\d+)\)?/.exec(line);
    if (!match) continue;
    frames.push({
      functionName: match[1]?.trim() ?? null,
      file: match[2] ?? null,
      line: match[3] ? Number(match[3]) : null,
      column: match[4] ? Number(match[4]) : null,
    });
    if (frames.length >= 20) break;
  }
  return frames;
}

function firstLocation(text: string): {
  file: string | null;
  line: number | null;
  column: number | null;
} {
  const match = FILE_LINE.exec(text);
  return {
    file: match?.[1] ?? null,
    line: match?.[2] ? Number(match[2]) : null,
    column: match?.[3] ? Number(match[3]) : null,
  };
}

export function normalizeDiagnostics(input: {
  source: string;
  stdout?: string;
  stderr?: string;
  message?: string;
}): DiagnosticResult {
  const text = [input.message, input.stderr, input.stdout].filter(Boolean).join('\n').trim();
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const observed = lines.slice(0, 30);
  const first = observed[0] ?? 'No output was captured.';
  const category = categoryFor(input.source, text);
  const location = firstLocation(text);
  const code = TS_ERROR.exec(text)?.[1] ?? TS_ERROR.exec(text)?.[2] ?? null;
  const frames = parseStackFrames(text);
  const evidence: DiagnosticEvidence[] = [
    {
      source: input.source,
      message: first.slice(0, 2_000),
      category,
      file: location.file,
      line: location.line,
      column: location.column,
      code,
      frames,
    },
  ];
  const likelyCauses: string[] = [];
  const suggestedFixes: string[] = [];
  switch (category) {
    case 'typescript':
      likelyCauses.push('A TypeScript type or configuration error is blocking compilation.');
      suggestedFixes.push(
        'Open the first reported file and line, correct the type error, then rerun typecheck and build.',
      );
      break;
    case 'dependency':
      likelyCauses.push(
        'A dependency is missing, unresolved or incompatible with the declared version range.',
      );
      suggestedFixes.push(
        'Review the dependency plan and lockfile, then install only through the approved installer.',
      );
      break;
    case 'build':
      likelyCauses.push('The framework build failed before producing a verified output directory.');
      suggestedFixes.push(
        'Fix the first build error, rebuild, and confirm the expected output directory exists.',
      );
      break;
    case 'network':
      likelyCauses.push(
        'A request failed because a network destination is unavailable or blocked.',
      );
      suggestedFixes.push(
        'Check the controlled route and confirm the service is running; do not add unrestricted network access.',
      );
      break;
    case 'database':
      likelyCauses.push(
        'The isolated database is unavailable or the connection configuration is wrong.',
      );
      suggestedFixes.push(
        'Inspect the workspace database state and the service environment without exposing credentials.',
      );
      break;
    case 'asset':
      likelyCauses.push('A local asset path is missing or the built output is incomplete.');
      suggestedFixes.push('Check the asset path, rebuild, and rerun browser verification.');
      break;
    case 'health':
      likelyCauses.push('The service did not satisfy its health contract.');
      suggestedFixes.push(
        'Inspect service logs and the health endpoint, then restart the service after correcting the failure.',
      );
      break;
    case 'runtime':
      likelyCauses.push('An exception occurred while the application was running.');
      suggestedFixes.push(
        'Use the first stack frame to locate the failure and add a focused regression test before changing code.',
      );
      break;
    default:
      likelyCauses.push('The evidence is insufficient to identify a single cause.');
      suggestedFixes.push(
        'Collect a failing command, service log or browser verification report before proposing a repair.',
      );
  }
  return {
    summary: `${category}: ${first.slice(0, 240)}`,
    category,
    severity: category === 'console' || category === 'asset' ? 'warning' : 'error',
    observed,
    evidence,
    likelyCauses,
    suggestedFixes,
    verified: false,
  };
}

export interface DiagnosticAnalysis {
  state: 'analysed' | 'unavailable';
  detail: string;
  text: string | null;
  provider: string | null;
  model: string | null;
}

export async function analyseDiagnostics(
  diagnostic: DiagnosticResult,
): Promise<DiagnosticAnalysis> {
  const provider = getDefaultProvider();
  const status = await provider.status();
  if (!status.usable) {
    return {
      state: 'unavailable',
      detail: `Gemini is not usable: ${status.detail}`,
      text: null,
      provider: status.id,
      model: status.model,
    };
  }
  try {
    const result = await provider.generate({
      systemInstruction:
        'You are A E, a careful debugging assistant. Distinguish observed evidence from hypotheses. Never claim a fix is verified. Return concise sections: Observed, Likely cause, Suggested fix, Verification step. Do not invent files, commands or metrics.',
      messages: [
        {
          role: 'user',
          content: [
            `Source: ${diagnostic.evidence[0]?.source ?? 'unknown'}`,
            `Summary: ${diagnostic.summary}`,
            'Observed output:',
            ...diagnostic.observed,
            'Suggested deterministic checks:',
            ...diagnostic.suggestedFixes,
          ].join('\n'),
        },
      ],
      maxOutputTokens: 1_200,
    });
    return {
      state: 'analysed',
      detail:
        'Gemini returned an unverified analysis; deterministic evidence remains authoritative.',
      text: result.text,
      provider: result.provider,
      model: result.model,
    };
  } catch (error) {
    return {
      state: 'unavailable',
      detail: error instanceof Error ? error.message : 'The analysis request failed.',
      text: null,
      provider: status.id,
      model: status.model,
    };
  }
}
