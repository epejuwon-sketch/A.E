import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import path from 'node:path';

import { AuthorizationError, ValidationError } from '@/lib/platform/errors';

import type {
  BrowserAction,
  BrowserExecutionPolicy,
  BrowserLocator,
  BrowserRisk,
  BrowserScope,
  BrowserStep,
} from './types';

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.0\.0\./,
  /^192\.168\./,
  /^198\.18\./,
  /^198\.19\./,
  /^22[4-9]\./,
  /^23\d\./,
  /^24\d\./,
  /^255\./,
];
const SENSITIVE_FIELD =
  /pass(word)?|secret|token|api[_-]?key|card|cc[-_]?|cvv|cvc|iban|routing|sort[_-]?code|ssn|social[_-]?security|passport|pin\b|credential/i;
const CONSEQUENTIAL_TEXT =
  /purchase|buy now|pay now|checkout|place order|transfer|send money|delete account|close account|change password|reset password|security setting|submit application|send message|publish|post publicly|subscribe|donate|confirm payment|wire|withdraw|book now|reserve/i;
const ALLOWED_ACTIONS = new Set<BrowserAction>([
  'navigate',
  'click',
  'double_click',
  'type',
  'clear',
  'select',
  'check',
  'uncheck',
  'submit',
  'scroll',
  'back',
  'forward',
  'reload',
  'wait',
  'inspect',
  'inspect_state',
  'read_text',
  'screenshot',
]);

export interface TargetPolicyOptions {
  scope: BrowserScope;
  allowedOrigin: string;
  allowedPathPrefix?: string;
  allowExternal?: boolean;
}

export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return PRIVATE_V4.some((pattern) => pattern.test(address));
  if (version === 6) {
    const normalized = address.toLowerCase();
    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('ff') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.') ||
      normalized.startsWith('::ffff:169.254.')
    );
  }
  return false;
}

function parseTarget(raw: string): URL {
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    throw new ValidationError('The browser target URL is malformed.');
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    throw new AuthorizationError('Browser sessions only allow HTTP or HTTPS targets.');
  }
  if (target.username || target.password) {
    throw new AuthorizationError('Browser targets must not contain credentials.');
  }
  if (target.hash) {
    throw new ValidationError('Browser targets must not contain a fragment.');
  }
  return target;
}

function originOf(value: string): string {
  return new URL(value).origin;
}

export function normalizeOrigin(value: string): string {
  const parsed = parseTarget(value);
  return parsed.origin;
}

export function allowedPathPrefix(value: string): string {
  const normalized = value.startsWith('/') ? value : `/${value}`;
  return normalized.endsWith('/') ? normalized : `${normalized}/`;
}

export function targetMatchesPolicy(raw: string, options: TargetPolicyOptions): URL {
  const target = parseTarget(raw);
  if (options.scope === 'preview') {
    if (target.origin !== originOf(options.allowedOrigin)) {
      throw new AuthorizationError('The browser target must stay on the preview origin.');
    }
    const prefix = allowedPathPrefix(options.allowedPathPrefix ?? '/');
    if (!target.pathname.startsWith(prefix)) {
      throw new AuthorizationError('The browser target must stay inside the preview path.');
    }
    return target;
  }
  if (!options.allowExternal) {
    throw new AuthorizationError(
      'External browser browsing is disabled. Enable an explicit policy before using it.',
    );
  }
  if (target.protocol !== 'https:') {
    throw new AuthorizationError('External browser targets must use HTTPS.');
  }
  if (target.port && target.port !== '443') {
    throw new AuthorizationError('External browser targets must use the default HTTPS port.');
  }
  if (target.origin !== originOf(options.allowedOrigin)) {
    throw new AuthorizationError('External navigation must stay on the authorised origin.');
  }
  return target;
}

export async function assertPublicDestination(raw: string): Promise<void> {
  const target = parseTarget(raw);
  if (target.hostname === 'localhost' || target.hostname.endsWith('.localhost')) {
    throw new AuthorizationError('Local destinations are not allowed for external browsing.');
  }
  if (isIP(target.hostname)) {
    if (isPrivateAddress(target.hostname)) {
      throw new AuthorizationError('Private and metadata network destinations are blocked.');
    }
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(target.hostname, { all: true, verbatim: true });
  } catch {
    throw new ValidationError('The browser target hostname could not be resolved.');
  }
  if (addresses.length === 0) {
    throw new ValidationError('The browser target hostname resolved to no addresses.');
  }
  if (addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new AuthorizationError('Private and metadata network destinations are blocked.');
  }
}

export function assertAllowedAction(action: BrowserAction): void {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new ValidationError('This browser action is not allowed.');
  }
}

export function assertLocator(locator: BrowserLocator | undefined): void {
  if (!locator) return;
  if (locator.strategy === 'role' && (!locator.role || !locator.name)) {
    throw new ValidationError('Role locators require a role and an accessible name.');
  }
  if (locator.strategy !== 'role' && !locator.value) {
    throw new ValidationError('The browser locator is missing its value.');
  }
  if (locator.strategy === 'css') {
    if (
      locator.value!.length > 300 ||
      /javascript:|data:text\/html|xpath=|<script/i.test(locator.value!)
    ) {
      throw new ValidationError('The CSS selector is not allowed.');
    }
  }
}

export function isSensitiveField(input: {
  type?: string | null;
  name?: string | null;
  id?: string | null;
  autocomplete?: string | null;
  label?: string | null;
  placeholder?: string | null;
}): boolean {
  if (input.type?.toLowerCase() === 'password') return true;
  if (
    input.autocomplete &&
    /cc-|current-password|new-password|one-time-code/i.test(input.autocomplete)
  )
    return true;
  return SENSITIVE_FIELD.test(
    [input.name, input.id, input.label, input.placeholder].filter(Boolean).join(' '),
  );
}

export function containsConsequentialIntent(value: string | null | undefined): boolean {
  return typeof value === 'string' && CONSEQUENTIAL_TEXT.test(value);
}

export function classifyStep(
  step: Pick<BrowserStep, 'action' | 'description' | 'value' | 'locator' | 'url'>,
  scope: BrowserScope,
): { risk: BrowserRisk; approvalRequired: boolean; reason: string | null } {
  if (step.action === 'navigate' && scope === 'external') {
    return {
      risk: 'high',
      approvalRequired: true,
      reason: 'External navigation is consequential.',
    };
  }
  const text = [step.description, step.value, step.url, step.locator?.name, step.locator?.value]
    .filter(Boolean)
    .join(' ');
  if (containsConsequentialIntent(text)) {
    return {
      risk: 'critical',
      approvalRequired: true,
      reason: 'The step appears to purchase, submit, message, delete, or change security settings.',
    };
  }
  if (step.action === 'submit' || step.action === 'select') {
    return {
      risk: 'high',
      approvalRequired: true,
      reason: 'The step submits or changes form state.',
    };
  }
  if (['click', 'double_click', 'type', 'clear', 'check', 'uncheck'].includes(step.action)) {
    return { risk: 'medium', approvalRequired: false, reason: null };
  }
  return { risk: 'low', approvalRequired: false, reason: null };
}

export function classifyPageInteraction(
  action: BrowserAction,
  scope: BrowserScope,
  text: string | null | undefined,
): { risk: BrowserRisk; approvalRequired: boolean; reason: string | null } {
  if (action === 'submit') {
    return { risk: 'high', approvalRequired: true, reason: 'Submitting a form changes state.' };
  }
  if (scope === 'external' && ['click', 'type', 'select', 'check', 'uncheck'].includes(action)) {
    return {
      risk: 'high',
      approvalRequired: true,
      reason: 'State-changing interactions on an external site require approval.',
    };
  }
  if (containsConsequentialIntent(text)) {
    return {
      risk: 'critical',
      approvalRequired: true,
      reason: 'The target appears consequential and must stop at a review screen.',
    };
  }
  if (['click', 'double_click', 'type', 'clear', 'select', 'check', 'uncheck'].includes(action)) {
    return { risk: 'medium', approvalRequired: false, reason: null };
  }
  return { risk: 'low', approvalRequired: false, reason: null };
}

export function policyForScope(input: {
  scope: BrowserScope;
  targetUrl: string;
  allowExternal: boolean;
}): BrowserExecutionPolicy {
  const target = parseTarget(input.targetUrl);
  const prefix =
    input.scope === 'preview'
      ? target.pathname.replace(/\/[^/]*$/, '/').replace(/\/$/, '') || '/'
      : '/';
  return {
    scope: input.scope,
    allowedOrigin: target.origin,
    allowedPathPrefix: prefix.endsWith('/') ? prefix : `${prefix}/`,
    network: input.scope === 'preview' ? 'host-preview' : 'bridge',
    allowExternal: false,
    allowDownloads: false,
    allowUploads: false,
    blockPrivateNetwork: true,
    blockMetadataEndpoints: true,
    maxSteps: 30,
    maxPageElements: 200,
    maxTextChars: 20_000,
    maxConsoleEvents: 100,
    maxNetworkEvents: 100,
  };
}

export function safeEvidenceRelativePath(value: string): string {
  const normalized = value.replaceAll('\\', '/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    normalized.split('/').some((part) => part === '..' || part === '.')
  ) {
    throw new ValidationError('The browser evidence path is not safe.');
  }
  return normalized;
}

export function resolveEvidencePath(root: string, relative: string): string {
  const safe = safeEvidenceRelativePath(relative);
  const absolute = path.resolve(root, safe);
  if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`)) {
    throw new ValidationError('The browser evidence path escapes its owner root.');
  }
  return absolute;
}

export function sanitizeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      url.searchParams.set(key, '[redacted]');
    }
    return url.toString();
  } catch {
    return '[invalid-url]';
  }
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]'],
  [/\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [redacted]'],
  [/\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|AIza)[-_A-Za-z0-9]{12,}\b/g, '[redacted-token]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-jwt]'],
  [/(?:password|passwd|secret|token|api[_-]?key|cookie)\s*[:=]\s*[^\s,;]+/gi, '[redacted]'],
];

export function redactText(value: string, limit = 2_000): string {
  // eslint-disable-next-line no-control-regex -- strip control characters from browser diagnostics.
  let text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  for (const [pattern, replacement] of SECRET_PATTERNS) text = text.replace(pattern, replacement);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function redactCapabilityUrl(raw: string): string {
  return raw.replace(/\/api\/preview\/(?:verify\/)?[A-Za-z0-9_-]{43}/g, '/api/preview/[redacted]');
}

export function syntheticTestData(seed = Date.now().toString(36)): {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
  password: string;
  message: string;
} {
  const safeSeed = seed.replace(/[^a-z0-9]/gi, '').slice(-8) || 'test';
  return {
    fullName: `A E Test ${safeSeed}`,
    firstName: 'A E',
    lastName: `Test ${safeSeed}`,
    email: `ae-test-${safeSeed}@example.test`,
    phone: '+1 555 0100',
    address: '1 Synthetic Test Street',
    city: 'Testville',
    postalCode: '00000',
    password: `Ae-${safeSeed}-Test!`,
    message: 'Synthetic A E browser verification message. No real person or account is involved.',
  };
}
