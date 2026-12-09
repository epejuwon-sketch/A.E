import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { sanitiseSecurityText } from './redaction';
import type { DependencyVulnerability, SecuritySeverity } from './types';

const OUTPUT_LIMIT = 2 * 1024 * 1024;

export interface DependencyAuditRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type DependencyAuditRunner = (cwd: string) => Promise<DependencyAuditRun>;

function append(current: string, chunk: Buffer): string {
  const next = current + chunk.toString('utf8');
  return Buffer.byteLength(next, 'utf8') <= OUTPUT_LIMIT
    ? next
    : Buffer.from(next, 'utf8').subarray(0, OUTPUT_LIMIT).toString('utf8');
}

function auditEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    CI: 'true',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
  };
}

export const defaultDependencyAuditRunner: DependencyAuditRunner = (cwd) =>
  new Promise((resolve) => {
    const child = spawn('npm', ['audit', '--json'], {
      cwd,
      env: auditEnv(),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 60_000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ exitCode: null, stdout, stderr: error.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr, timedOut });
    });
  });

export interface ParsedDependencyAudit {
  packageCount: number;
  counts: {
    critical: number;
    high: number;
    moderate: number;
    low: number;
    info: number;
    total: number;
  };
  vulnerabilities: DependencyVulnerability[];
}

function severity(value: unknown): SecuritySeverity | null {
  if (value === 'moderate') return 'medium';
  return value === 'critical' || value === 'high' || value === 'low' || value === 'info'
    ? value
    : null;
}

function advisoryFor(value: unknown): { title: string | null; url: string | null } {
  if (typeof value === 'string') return { title: value.slice(0, 300), url: null };
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'object' && entry !== null) {
        const record = entry as Record<string, unknown>;
        if (typeof record.title === 'string') {
          return {
            title: record.title.slice(0, 300),
            url:
              typeof record.url === 'string' && record.url.startsWith('https://')
                ? record.url.slice(0, 300)
                : null,
          };
        }
      } else if (typeof entry === 'string') {
        return { title: entry.slice(0, 300), url: null };
      }
    }
  }
  return { title: null, url: null };
}

export function parseNpmAudit(stdout: string): ParsedDependencyAudit {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Audit output was not JSON.');
  const record = parsed as Record<string, unknown>;
  const vulnerabilitiesRecord =
    typeof record.vulnerabilities === 'object' && record.vulnerabilities !== null
      ? (record.vulnerabilities as Record<string, unknown>)
      : {};
  const vulnerabilities: DependencyVulnerability[] = [];
  for (const [packageName, value] of Object.entries(vulnerabilitiesRecord)) {
    if (typeof value !== 'object' || value === null) continue;
    const entry = value as Record<string, unknown>;
    const level = severity(entry.severity);
    if (!level) continue;
    const advisory = advisoryFor(entry.via);
    vulnerabilities.push({
      packageName: packageName.slice(0, 200),
      severity: level,
      direct: entry.isDirect === true,
      range: typeof entry.range === 'string' ? entry.range.slice(0, 200) : '',
      advisory: advisory.title,
      fixAvailable: entry.fixAvailable === true,
      url: advisory.url,
    });
  }
  const metadata =
    typeof record.metadata === 'object' && record.metadata !== null
      ? (record.metadata as Record<string, unknown>)
      : {};
  const metadataVulnerabilities =
    typeof metadata.vulnerabilities === 'object' && metadata.vulnerabilities !== null
      ? (metadata.vulnerabilities as Record<string, unknown>)
      : {};
  const dependencies =
    typeof metadata.dependencies === 'object' && metadata.dependencies !== null
      ? (metadata.dependencies as Record<string, unknown>)
      : {};
  const count = (key: string) => {
    const value = metadataVulnerabilities[key];
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  };
  const counts = {
    critical: count('critical'),
    high: count('high'),
    moderate: count('moderate'),
    low: count('low'),
    info: count('info'),
    total: count('total'),
  };
  if (counts.total === 0) {
    counts.total = counts.critical + counts.high + counts.moderate + counts.low + counts.info;
  }
  if (counts.total === 0) counts.total = vulnerabilities.length;
  return {
    packageCount:
      typeof dependencies.total === 'number' && Number.isFinite(dependencies.total)
        ? Math.max(0, Math.trunc(dependencies.total))
        : 0,
    counts,
    vulnerabilities,
  };
}

export async function lockfileHash(cwd: string): Promise<string | null> {
  try {
    const buffer = await readFile(path.join(cwd, 'package-lock.json'));
    return createHash('sha256').update(buffer).digest('hex');
  } catch {
    return null;
  }
}

export function auditFailureDetail(run: DependencyAuditRun): {
  code: string;
  detail: string;
} {
  if (run.timedOut) {
    return {
      code: 'audit_timeout',
      detail: 'The npm audit did not complete within the 60 second limit.',
    };
  }
  return {
    code: 'audit_unavailable',
    detail: sanitiseSecurityText(
      run.stderr || run.stdout || 'npm audit did not return a usable result.',
      'npm audit did not return a usable result.',
    ).slice(0, 1_000),
  };
}
