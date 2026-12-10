import { ValidationError } from '@/lib/platform/errors';

export interface CommandDefinition {
  id: string;
  label: string;
  executable: string;
  args: string[];
  script?: string;
  description: string;
}

const PROJECT_SCRIPTS = new Set(['lint', 'typecheck', 'test', 'build', 'format:check']);

const DEFINITIONS: CommandDefinition[] = [
  {
    id: 'node.version',
    label: 'Node runtime version',
    executable: 'node',
    args: ['--version'],
    description: 'Reads the Node.js version inside the isolated workspace runtime.',
  },
  {
    id: 'npm.version',
    label: 'npm version',
    executable: 'npm',
    args: ['--version'],
    description: 'Reads the npm version inside the isolated workspace runtime.',
  },
  ...Array.from(PROJECT_SCRIPTS).map((script) => ({
    id: `project.${script.replaceAll(':', '-')}`,
    label: `npm run ${script}`,
    executable: 'npm',
    args: ['--ignore-scripts', 'run', script],
    script,
    description: `Runs the workspace's declared “${script}” script without lifecycle hooks.`,
  })),
];

const BY_ID = new Map(DEFINITIONS.map((definition) => [definition.id, definition]));

export function commandCatalogue(): CommandDefinition[] {
  return DEFINITIONS.map((definition) => ({ ...definition, args: [...definition.args] }));
}

export function commandDefinition(commandId: string): CommandDefinition {
  const definition = BY_ID.get(commandId);
  if (!definition) {
    throw new ValidationError('That command is not on the development allowlist.');
  }
  return { ...definition, args: [...definition.args] };
}

export function assertProjectScriptAllowed(commandId: string, packageJson: unknown): void {
  const definition = commandDefinition(commandId);
  if (!definition.script) return;
  if (!packageJson || typeof packageJson !== 'object') {
    throw new ValidationError('A package.json is required before running a project script.');
  }
  const scripts = (packageJson as { scripts?: unknown }).scripts;
  if (!scripts || typeof scripts !== 'object') {
    throw new ValidationError('The workspace package.json has no scripts.');
  }
  const script = (scripts as Record<string, unknown>)[definition.script];
  if (typeof script !== 'string' || script.trim().length === 0) {
    throw new ValidationError(
      `The workspace package.json does not declare “${definition.script}”.`,
    );
  }
  if (script.length > 2_000) {
    throw new ValidationError('The workspace script is too long to execute safely.');
  }
}
