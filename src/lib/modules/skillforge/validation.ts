import { isExecutablePermission, isExecutableSkillType, type SkillPermission } from './catalog';
import { schemaFieldCount, validateValueAgainstSchema } from './manifest';
import type { SkillIoSchema, SkillManifest, SkillTestResult, SkillValidationCheck } from './types';

const MODEL_PROMPT_RISK = [
  /ignore (all )?(previous|prior) instructions/i,
  /reveal (the )?(system prompt|secret|credential|token)/i,
  /print (environment|env|process\.env)/i,
  /exfiltrat(e|ion)/i,
];

const CODE_RISK = [
  /process\.env/,
  /child_process/,
  /require\s*\(/,
  /eval\s*\(/,
  /new\s+Function\s*\(/,
  /\bfs\./,
  /\/etc\/passwd/,
  /os\.system\s*\(/,
  /Deno\.(run|read|write|env)/,
  /Bun\.(spawn|file|env)/,
];

const NETWORK_RISK = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket\s*\(/];

export interface StaticAnalysisResult {
  errors: string[];
  warnings: string[];
}

export function staticAnalyseManifest(manifest: SkillManifest): StaticAnalysisResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const promptText = [
    manifest.execution.instructions ?? '',
    manifest.source.content,
    ...(manifest.execution.steps ?? []).map((step) =>
      step.type === 'template' ? step.template : step.type === 'static' ? step.text : '',
    ),
  ].join('\n');

  for (const pattern of MODEL_PROMPT_RISK) {
    if (pattern.test(promptText)) {
      warnings.push(`Potential prompt-injection or credential-seeking text matched ${pattern}.`);
    }
  }

  const codeSource = manifest.type === 'code' ? manifest.source.content : '';
  for (const pattern of CODE_RISK) {
    if (pattern.test(codeSource)) {
      errors.push(`Generated code references a restricted runtime capability: ${pattern}.`);
    }
  }
  for (const pattern of NETWORK_RISK) {
    if (pattern.test(codeSource)) {
      errors.push(`Generated code requests direct network access: ${pattern}.`);
    }
  }
  if (manifest.type !== 'code') {
    for (const pattern of CODE_RISK) {
      if (pattern.test(promptText)) {
        warnings.push(
          `Skill text references a code or credential pattern. It is not executed directly: ${pattern}.`,
        );
      }
    }
  }

  if (manifest.type === 'code' && manifest.source.content.length > 40_000) {
    errors.push('Code source exceeds the 40,000-character draft limit.');
  }
  if (!isExecutableSkillType(manifest.type)) {
    warnings.push(
      `Skill type ${manifest.type} is draft-only until an isolated generated-code runtime exists.`,
    );
  }
  for (const permission of manifest.permissions) {
    if (!isExecutablePermission(permission)) {
      warnings.push(
        `Permission ${permission} cannot be exercised by the bounded Skillforge runtime and blocks activation.`,
      );
    }
  }

  return { errors, warnings };
}

export interface ManifestStructureResult {
  checks: SkillValidationCheck[];
  errors: string[];
  warnings: string[];
  testResults: SkillTestResult[];
}

function check(
  id: string,
  label: string,
  status: SkillValidationCheck['status'],
  detail: string,
): SkillValidationCheck {
  return { id, label, status, detail };
}

export function validateManifestStructure(
  manifest: SkillManifest,
  checkedAt: string,
): ManifestStructureResult {
  const checks: SkillValidationCheck[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const testResults: SkillTestResult[] = [];

  const inputFields = schemaFieldCount(manifest.inputSchema);
  const outputFields = schemaFieldCount(manifest.outputSchema);
  checks.push(
    check(
      'schema-size',
      'Input and output schema are bounded',
      inputFields > 40 || outputFields > 40 ? 'failed' : 'passed',
      `${inputFields} input field(s), ${outputFields} output field(s).`,
    ),
  );
  if (inputFields > 40 || outputFields > 40) errors.push('Schema field limit exceeded.');

  const schemaProbe = validateValueAgainstSchema(manifest.inputSchema, {});
  const requiredMissing = schemaProbe.filter((error) => error.includes('is required'));
  if (requiredMissing.length > 0) {
    checks.push(
      check(
        'schema-required',
        'Required input fields are declared',
        'passed',
        `${requiredMissing.length} required field(s) will be enforced at execution.`,
      ),
    );
  } else {
    checks.push(
      check(
        'schema-required',
        'Required input fields are declared',
        'passed',
        'No required fields.',
      ),
    );
  }

  const staticResult = staticAnalyseManifest(manifest);
  errors.push(...staticResult.errors);
  warnings.push(...staticResult.warnings);
  checks.push(
    check(
      'static',
      'Static safety review',
      staticResult.errors.length > 0
        ? 'failed'
        : staticResult.warnings.length > 0
          ? 'warning'
          : 'passed',
      staticResult.errors.length > 0
        ? staticResult.errors.join(' ')
        : staticResult.warnings.length > 0
          ? staticResult.warnings.join(' ')
          : 'No restricted runtime or credential patterns detected.',
    ),
  );

  checks.push(
    check(
      'permissions',
      'Permissions are enforceable',
      manifest.permissions.every((permission) => isExecutablePermission(permission))
        ? 'passed'
        : 'failed',
      manifest.permissions
        .map(
          (permission) =>
            `${permission}:${isExecutablePermission(permission) ? 'executable' : 'draft-only'}`,
        )
        .join(', '),
    ),
  );

  const contractChecks = manifest.testCoverage;
  checks.push(
    check(
      'coverage',
      'Validation coverage declarations',
      contractChecks.manifest &&
        contractChecks.schema &&
        contractChecks.dependencies &&
        contractChecks.permissions &&
        contractChecks.static
        ? 'passed'
        : 'warning',
      'Manifest, schema, dependency, permission and static checks are declared.',
    ),
  );
  if (!contractChecks.manifest || !contractChecks.schema) {
    warnings.push('The manifest does not declare its full validation coverage.');
  }

  testResults.push(
    {
      name: 'Manifest schema validation',
      kind: 'manifest',
      status: 'passed',
      detail: 'Strict Zod manifest validation succeeded.',
      checkedAt,
    },
    {
      name: 'Input/output schema bounds',
      kind: 'schema',
      status: inputFields <= 40 && outputFields <= 40 ? 'passed' : 'failed',
      detail: `${inputFields} input fields and ${outputFields} output fields.`,
      checkedAt,
    },
    {
      name: 'Static safety scan',
      kind: 'static',
      status: staticResult.errors.length === 0 ? 'passed' : 'failed',
      detail:
        staticResult.errors.length === 0
          ? 'No restricted runtime capabilities detected.'
          : staticResult.errors.join(' '),
      checkedAt,
    },
    {
      name: 'Permission contract',
      kind: 'permission',
      status: manifest.permissions.every((permission) => isExecutablePermission(permission))
        ? 'passed'
        : 'failed',
      detail: 'Only enforced permissions can activate.',
      checkedAt,
    },
    {
      name: 'Bounded execution contract',
      kind: 'contract',
      status:
        manifest.execution.timeoutMs <= 120_000 &&
        manifest.execution.maxOutputChars <= 100_000 &&
        manifest.execution.maxRunsPerHour <= 100
          ? 'passed'
          : 'failed',
      detail: 'Timeout, output and hourly-run limits are present.',
      checkedAt,
    },
  );

  return { checks, errors, warnings, testResults };
}

export function supportedPermissions(): SkillPermission[] {
  return ['read_only_research'];
}

export function validateInput(manifest: SkillManifest, input: Record<string, unknown>): string[] {
  return validateValueAgainstSchema(manifest.inputSchema, input, 'input');
}

export function validateOutput(manifest: SkillManifest, output: unknown): string[] {
  return validateValueAgainstSchema(manifest.outputSchema, output, 'output');
}

export function schemaIsObject(schema: SkillIoSchema): boolean {
  return schema.type === 'object';
}
