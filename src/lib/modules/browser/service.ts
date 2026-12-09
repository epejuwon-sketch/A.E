import { randomUUID } from 'node:crypto';

import { getServerEnv } from '@/lib/platform/env';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';
import { getPreviewService } from '@/lib/modules/development/preview/service';

import {
  assertAllowedAction,
  assertLocator,
  assertPublicDestination,
  classifyPageInteraction,
  classifyStep,
  normalizeOrigin,
  policyForScope,
  redactCapabilityUrl,
  redactText,
  sanitizeUrl,
  targetMatchesPolicy,
} from './policies';
import {
  assertBrowserApprovalUsable,
  BROWSER_APPROVAL_ACTION,
  workflowApprovalHash,
} from './approval';
import { getBrowserRepository, type BrowserRepository } from './repository';
import { getBrowserEvidenceStore, type BrowserEvidenceStore } from './evidence';
import {
  getBrowserRuntime,
  type BrowserRuntimeCommand,
  type BrowserRuntimeSession,
  type DockerBrowserRuntime,
} from './runtime/docker-runtime';
import type {
  BrowserActionEvidence,
  BrowserApprovalRecord,
  BrowserAssertionResult,
  BrowserEvidenceReference,
  BrowserExpectedOutcome,
  BrowserPageSnapshot,
  BrowserResourceLimits,
  BrowserSessionRecord,
  BrowserStep,
  BrowserViewport,
  BrowserWorkflowDetail,
  BrowserWorkflowRecord,
  BrowserWorkflowRunRecord,
  BrowserStatus,
} from './types';
import type { BrowserActionInput, CreateSessionInput, CreateWorkflowInput } from './contracts';

const ACTIVE_SESSION_STATES = new Set(['starting', 'ready', 'busy']);
const TERMINAL_WORKFLOW_STATES = new Set([
  'passed',
  'failed',
  'partially_verified',
  'blocked',
  'cancelled',
  'expired',
]);
const DEFAULT_VIEWPORT: BrowserViewport = { name: 'desktop', width: 1440, height: 900 };

function publish(
  topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
  payload: Record<string, unknown>,
): void {
  void waterflow.publish(createEnvelope(topic, 'browser', payload));
}

function redactUrl(value: string | null): string | null {
  return value ? redactCapabilityUrl(sanitizeUrl(value)) : null;
}

function maxRisk(
  left: BrowserWorkflowRecord['risk'],
  right: BrowserWorkflowRecord['risk'],
): BrowserWorkflowRecord['risk'] {
  const order = { low: 0, medium: 1, high: 2, critical: 3 } as const;
  return order[left] >= order[right] ? left : right;
}

function stepTarget(step: BrowserStep): string | null {
  if (step.url) return redactUrl(step.url);
  if (!step.locator) return null;
  return `${step.locator.strategy}:${step.locator.role ?? step.locator.value ?? step.locator.name ?? ''}`;
}

function sanitizePageSnapshot(snapshot: BrowserPageSnapshot): BrowserPageSnapshot {
  return {
    ...snapshot,
    page: {
      ...snapshot.page,
      url: redactCapabilityUrl(snapshot.page.url),
      visibleText: redactText(snapshot.page.visibleText),
      links: snapshot.page.links.map((link) => ({
        ...link,
        href: link.href ? redactCapabilityUrl(sanitizeUrl(link.href)) : null,
      })),
    },
    console: snapshot.console.map((event) => ({
      ...event,
      text: redactText(event.text),
      pageUrl: redactCapabilityUrl(event.pageUrl),
    })),
    pageErrors: snapshot.pageErrors.map((error) => redactText(error)),
    network: snapshot.network.map((event) => ({
      ...event,
      url: redactCapabilityUrl(sanitizeUrl(event.url)),
    })),
    accessibility: snapshot.accessibility.map((finding) => ({
      ...finding,
      evidence: redactText(finding.evidence),
    })),
  };
}

function normalizeExpectedOutcomes(
  outcomes: BrowserExpectedOutcome[],
  targetOrigin: string,
): BrowserExpectedOutcome[] {
  return outcomes.map((outcome) => {
    if (outcome.locator) assertLocator(outcome.locator);
    if (outcome.type === 'url_contains' || outcome.type === 'url_matches') {
      if (!outcome.value) throw new ValidationError('A URL expectation requires a value.');
      if (outcome.value.length > 2_000)
        throw new ValidationError('The URL expectation is too long.');
    }
    if (
      ['title_contains', 'text_visible', 'text_absent', 'value_equals', 'http_status'].includes(
        outcome.type,
      ) &&
      outcome.value === undefined
    ) {
      throw new ValidationError('This browser expectation requires a value.');
    }
    if (
      ['element_visible', 'element_hidden', 'element_count', 'value_equals'].includes(
        outcome.type,
      ) &&
      !outcome.locator
    ) {
      throw new ValidationError('This browser expectation requires a locator.');
    }
    if (outcome.type === 'element_count' && outcome.count === undefined) {
      throw new ValidationError('An element-count expectation requires a count.');
    }
    if (outcome.value && /javascript:/i.test(outcome.value)) {
      throw new ValidationError('JavaScript URLs are not allowed in browser expectations.');
    }
    if (outcome.type === 'url_contains' && !outcome.value!.startsWith('/')) {
      const target = new URL(outcome.value!);
      if (target.origin !== targetOrigin) {
        throw new AuthorizationError('URL expectations must stay on the session origin.');
      }
    }
    return outcome;
  });
}

export interface BrowserSessionResult {
  session: BrowserSessionRecord;
  page: BrowserPageSnapshot | null;
}

export interface BrowserService {
  status(): Promise<BrowserStatus>;
  createSession(ownerId: string, input: CreateSessionInput): Promise<BrowserSessionResult>;
  listSessions(
    ownerId: string,
    options?: { limit?: number; previewId?: string | null },
  ): Promise<{ items: BrowserSessionRecord[]; total: number }>;
  getSession(ownerId: string, sessionId: string): Promise<BrowserSessionRecord>;
  navigate(
    ownerId: string,
    sessionId: string,
    input: { url?: string; path?: string; timeoutMs?: number },
  ): Promise<{ session: BrowserSessionRecord; page: BrowserPageSnapshot }>;
  inspect(ownerId: string, sessionId: string): Promise<BrowserPageSnapshot>;
  act(
    ownerId: string,
    sessionId: string,
    input: BrowserActionInput,
  ): Promise<{ result: unknown; page: BrowserPageSnapshot | null }>;
  screenshot(ownerId: string, sessionId: string): Promise<BrowserEvidenceReference>;
  stop(ownerId: string, sessionId: string): Promise<BrowserSessionRecord>;
  revoke(ownerId: string, sessionId: string): Promise<BrowserSessionRecord>;
  sweep(): Promise<number>;
  createWorkflow(ownerId: string, input: CreateWorkflowInput): Promise<BrowserWorkflowDetail>;
  listWorkflows(
    ownerId: string,
    options?: { limit?: number; sessionId?: string | null },
  ): Promise<{ items: BrowserWorkflowRecord[]; total: number }>;
  getWorkflow(ownerId: string, workflowId: string): Promise<BrowserWorkflowDetail>;
  approveWorkflow(
    ownerId: string,
    workflowId: string,
    decision: 'approve' | 'reject',
    reason?: string,
  ): Promise<BrowserWorkflowDetail>;
  executeWorkflow(ownerId: string, workflowId: string): Promise<BrowserWorkflowDetail>;
  cancelWorkflow(ownerId: string, workflowId: string): Promise<BrowserWorkflowDetail>;
  readEvidence(
    ownerId: string,
    evidencePath: string,
  ): Promise<{ buffer: Buffer; contentType: string }>;
}

export interface BrowserServiceOptions {
  repository?: BrowserRepository;
  runtime?: DockerBrowserRuntime;
  evidence?: BrowserEvidenceStore;
  previews?: Pick<ReturnType<typeof getPreviewService>, 'get' | 'open'>;
  now?: () => Date;
}

export function createBrowserService(options: BrowserServiceOptions = {}): BrowserService {
  const repository = options.repository ?? getBrowserRepository();
  const runtime = options.runtime ?? getBrowserRuntime();
  const evidence = options.evidence ?? getBrowserEvidenceStore();
  const previews = options.previews ?? getPreviewService();
  const now = options.now ?? (() => new Date());
  const sessions = new Map<string, BrowserRuntimeSession>();
  const sessionUrls = new Map<string, string>();
  const sessionPrefixes = new Map<string, string>();
  const runningWorkflows = new Set<string>();
  const cancelledWorkflows = new Set<string>();

  function envLimits(): BrowserResourceLimits {
    const env = getServerEnv();
    return {
      memoryMb: env.A_E_BROWSER_MEMORY_MB,
      cpuLimit: env.A_E_BROWSER_CPUS,
      pidsLimit: env.A_E_BROWSER_PIDS_LIMIT,
      ttlMinutes: env.A_E_BROWSER_TTL_MINUTES,
      navigationTimeoutMs: env.A_E_BROWSER_NAVIGATION_TIMEOUT_MS,
      actionTimeoutMs: env.A_E_BROWSER_ACTION_TIMEOUT_MS,
    };
  }

  async function requireSession(ownerId: string, sessionId: string): Promise<BrowserSessionRecord> {
    const session = await repository.getSession(ownerId, sessionId);
    if (!session) throw new NotFoundError('The browser session was not found.');
    if (session.status === 'revoked')
      throw new AuthorizationError('This browser session was revoked.');
    if (session.expiresAt <= now().toISOString()) {
      await expireSession(session);
      throw new ConflictError('This browser session has expired.');
    }
    return session;
  }

  async function expireSession(session: BrowserSessionRecord): Promise<void> {
    const runtimeSession = sessions.get(session.id);
    if (runtimeSession) {
      await runtimeSession.stop().catch(() => undefined);
      sessions.delete(session.id);
    }
    await runtime.stop(session.id).catch(() => undefined);
    await repository.updateSession(session.ownerId, session.id, {
      status: 'expired',
      stoppedAt: now().toISOString(),
      failureReason: 'The browser session reached its expiry time.',
      lastActivityAt: now().toISOString(),
    });
    publish(WATERFLOW_TOPICS.browserSessionExpired, {
      sessionId: session.id,
      ownerId: session.ownerId,
      correlationId: session.correlationId,
    });
  }

  async function activeRuntime(session: BrowserSessionRecord): Promise<BrowserRuntimeSession> {
    const current = await requireSession(session.ownerId, session.id);
    const runtimeSession = sessions.get(current.id);
    if (!runtimeSession) {
      await repository.updateSession(current.ownerId, current.id, {
        status: 'failed',
        failureReason:
          'The isolated browser process is no longer attached. Start a new session to continue.',
      });
      throw new ConflictError(
        'The isolated browser process is no longer available. Start a new session.',
      );
    }
    return runtimeSession;
  }

  async function updateActivity(
    session: BrowserSessionRecord,
    result: { url?: string | null; title?: string | null; status?: number | null },
    status: BrowserSessionRecord['status'] = 'ready',
  ): Promise<BrowserSessionRecord> {
    const updated = await repository.updateSession(session.ownerId, session.id, {
      status,
      currentUrl: result.url ? redactUrl(result.url) : session.currentUrl,
      currentTitle: result.title ?? session.currentTitle,
      lastActivityAt: now().toISOString(),
    });
    return updated ?? session;
  }

  function runtimeStartCommand(
    session: BrowserSessionRecord,
    url: string,
    prefix: string,
    viewport: BrowserViewport,
  ): Promise<BrowserRuntimeSession> {
    return runtime.start({
      sessionId: session.id,
      evidenceDir: evidence.sessionDirectory(session.ownerId, session.id),
      viewport,
      allowedOrigin: new URL(url).origin,
      allowedPathPrefix: prefix,
      networkMode: session.executionPolicy.network,
      timeoutMs: Math.max(10_000, session.resourceLimits.navigationTimeoutMs + 5_000),
      actionTimeoutMs: session.resourceLimits.actionTimeoutMs,
    });
  }

  function resolveTarget(
    session: BrowserSessionRecord,
    input: { url?: string; path?: string },
  ): string {
    const base = sessionUrls.get(session.id);
    if (!base) throw new ConflictError('The browser session has no active target.');
    let raw = input.url;
    if (!raw && input.path) {
      const target = new URL(base);
      target.pathname = `${sessionPrefixes.get(session.id) ?? target.pathname}${input.path.replace(/^\/+/, '')}`;
      raw = target.toString();
    }
    if (!raw) throw new ValidationError('A URL or path is required.');
    targetMatchesPolicy(raw, {
      scope: session.scope,
      allowedOrigin: session.executionPolicy.allowedOrigin,
      allowedPathPrefix:
        sessionPrefixes.get(session.id) ?? session.executionPolicy.allowedPathPrefix,
      allowExternal: session.scope === 'external' && getServerEnv().A_E_BROWSER_ALLOW_EXTERNAL,
    });
    return raw;
  }

  async function send<T>(
    runtimeSession: BrowserRuntimeSession,
    command: BrowserRuntimeCommand,
    timeoutMs: number,
  ): Promise<T> {
    return (await runtimeSession.send(command, timeoutMs)) as T;
  }

  async function inspectRuntime(
    session: BrowserSessionRecord,
    runtimeSession: BrowserRuntimeSession,
  ): Promise<BrowserPageSnapshot> {
    const result = await send<{
      page: BrowserPageSnapshot['page'];
      console: BrowserPageSnapshot['console'];
      pageErrors: string[];
      network: BrowserPageSnapshot['network'];
      accessibility: BrowserPageSnapshot['accessibility'];
    }>(runtimeSession, { type: 'inspect' }, session.resourceLimits.navigationTimeoutMs);
    const snapshot = sanitizePageSnapshot({
      page: result.page,
      console: result.console ?? [],
      pageErrors: result.pageErrors ?? [],
      network: result.network ?? [],
      accessibility: result.accessibility ?? [],
      screenshot: null,
    });
    for (const event of snapshot.console.filter((event) => event.type === 'error')) {
      publish(WATERFLOW_TOPICS.browserConsoleError, {
        sessionId: session.id,
        ownerId: session.ownerId,
        text: event.text,
      });
    }
    for (const event of snapshot.network.filter((event) => event.failure)) {
      publish(WATERFLOW_TOPICS.browserNetworkFailure, {
        sessionId: session.id,
        ownerId: session.ownerId,
        url: event.url,
        failure: event.failure,
      });
    }
    for (const finding of snapshot.accessibility.filter(
      (finding) => finding.severity === 'serious',
    )) {
      publish(WATERFLOW_TOPICS.browserAccessibilityFinding, {
        sessionId: session.id,
        ownerId: session.ownerId,
        rule: finding.rule,
        element: finding.element,
      });
    }
    return snapshot;
  }

  async function createSession(
    ownerId: string,
    input: CreateSessionInput,
  ): Promise<BrowserSessionResult> {
    const env = getServerEnv();
    const status = await runtime.status();
    if (status.state !== 'ready') throw new ConflictError(status.detail);
    const active = await repository.countActiveSessions(ownerId);
    if (active >= env.A_E_BROWSER_MAX_ACTIVE_PER_OWNER) {
      throw new ConflictError(
        `This owner already has ${active} active browser sessions. Stop one before starting another.`,
      );
    }

    let scope: BrowserSessionRecord['scope'] = 'preview';
    let targetUrl: string;
    let previewId: string | null = null;
    let workspaceId: string | null = null;
    if (input.previewId) {
      const detail = await previews.get(ownerId, input.previewId);
      if (!['running', 'healthy', 'unhealthy'].includes(detail.preview.state)) {
        throw new ConflictError('The preview is not running.');
      }
      previewId = detail.preview.id;
      workspaceId = detail.preview.workspaceId;
      const opened = await previews.open(ownerId, input.previewId);
      targetUrl = opened.previewUrl;
    } else {
      scope = 'external';
      if (!input.allowExternal || !env.A_E_BROWSER_ALLOW_EXTERNAL) {
        throw new AuthorizationError(
          'External browser browsing is disabled. An explicit owner policy is required.',
        );
      }
      targetUrl = input.url!;
      await assertPublicDestination(targetUrl);
      normalizeOrigin(targetUrl);
    }

    const createdAt = now().toISOString();
    const limits = envLimits();
    const ttl = input.ttlMinutes ?? limits.ttlMinutes;
    const policy = policyForScope({
      scope,
      targetUrl,
      allowExternal: scope === 'external' && env.A_E_BROWSER_ALLOW_EXTERNAL,
    });
    const session: BrowserSessionRecord = {
      id: randomUUID(),
      ownerId,
      workspaceId,
      previewId,
      browserType: 'chromium',
      browserVersion: null,
      status: 'starting',
      scope,
      targetOrigin: policy.allowedOrigin,
      executionPolicy: {
        ...policy,
        allowedPathPrefix: scope === 'preview' ? '/api/preview/' : policy.allowedPathPrefix,
      },
      resourceLimits: {
        ...limits,
        ttlMinutes: ttl,
      },
      runtimeIdentifier: null,
      currentUrl: null,
      currentTitle: null,
      failureReason: null,
      correlationId: randomUUID(),
      createdAt,
      updatedAt: createdAt,
      lastActivityAt: createdAt,
      expiresAt: new Date(Date.parse(createdAt) + ttl * 60_000).toISOString(),
      stoppedAt: null,
      revokedAt: null,
    };
    await repository.createSession(session);
    await evidence.prepareSession(ownerId, session.id);
    publish(WATERFLOW_TOPICS.browserSessionCreated, {
      sessionId: session.id,
      ownerId,
      previewId,
      scope,
      correlationId: session.correlationId,
    });

    const actualPrefix = new URL(targetUrl).pathname.replace(/[^/]*$/, '');
    sessionUrls.set(session.id, targetUrl);
    sessionPrefixes.set(session.id, actualPrefix);
    try {
      const runtimeSession = await runtimeStartCommand(
        session,
        targetUrl,
        actualPrefix,
        input.viewport ?? DEFAULT_VIEWPORT,
      );
      sessions.set(session.id, runtimeSession);
      const navigation = await send<{ status: number | null; url: string; title: string }>(
        runtimeSession,
        {
          type: 'navigate',
          url: targetUrl,
          timeoutMs: session.resourceLimits.navigationTimeoutMs,
        },
        session.resourceLimits.navigationTimeoutMs + 5_000,
      );
      const updated = await repository.updateSession(ownerId, session.id, {
        status: 'ready',
        browserVersion: runtimeSession.browserVersion,
        runtimeIdentifier: `ae-browser-${session.id}`,
        currentUrl: redactUrl(navigation.url),
        currentTitle: navigation.title,
        lastActivityAt: now().toISOString(),
      });
      publish(WATERFLOW_TOPICS.browserSessionStarted, {
        sessionId: session.id,
        ownerId,
        browserVersion: runtimeSession.browserVersion,
        correlationId: session.correlationId,
      });
      return {
        session: updated ?? session,
        page: await inspectRuntime(updated ?? session, runtimeSession),
      };
    } catch (error) {
      await runtime.stop(session.id).catch(() => undefined);
      sessions.delete(session.id);
      const detail =
        error instanceof Error ? error.message.slice(0, 2_000) : 'The browser runtime failed.';
      await repository.updateSession(ownerId, session.id, {
        status: 'failed',
        failureReason: detail,
      });
      throw new ConflictError('The isolated browser session did not start.');
    }
  }

  async function navigate(
    ownerId: string,
    sessionId: string,
    input: { url?: string; path?: string; timeoutMs?: number },
  ): Promise<{ session: BrowserSessionRecord; page: BrowserPageSnapshot }> {
    const session = await requireSession(ownerId, sessionId);
    const target = resolveTarget(session, input);
    const runtimeSession = await activeRuntime(session);
    const result = await send<{ url: string; title: string; status: number | null }>(
      runtimeSession,
      {
        type: 'navigate',
        url: target,
        timeoutMs: input.timeoutMs ?? session.resourceLimits.navigationTimeoutMs,
      },
      (input.timeoutMs ?? session.resourceLimits.navigationTimeoutMs) + 5_000,
    );
    const updated = await updateActivity(session, result);
    publish(WATERFLOW_TOPICS.browserNavigationCompleted, {
      sessionId: session.id,
      ownerId,
      url: redactUrl(result.url),
      status: result.status,
    });
    return { session: updated, page: await inspectRuntime(updated, runtimeSession) };
  }

  async function inspect(ownerId: string, sessionId: string): Promise<BrowserPageSnapshot> {
    const session = await requireSession(ownerId, sessionId);
    const runtimeSession = await activeRuntime(session);
    const snapshot = await inspectRuntime(session, runtimeSession);
    await updateActivity(session, { url: snapshot.page.url, title: snapshot.page.title });
    publish(WATERFLOW_TOPICS.browserPageInspected, {
      sessionId: session.id,
      ownerId,
      url: redactUrl(snapshot.page.url),
      elementCounts: snapshot.page.counts,
    });
    return snapshot;
  }

  async function act(
    ownerId: string,
    sessionId: string,
    input: BrowserActionInput,
  ): Promise<{ result: unknown; page: BrowserPageSnapshot | null }> {
    const session = await requireSession(ownerId, sessionId);
    assertAllowedAction(input.action);
    if (input.action === 'navigate') {
      if (!input.url && !input.path) throw new ValidationError('A navigation target is required.');
      const navigation = await navigate(ownerId, sessionId, {
        url: input.url,
        path: input.path,
        timeoutMs: input.timeoutMs,
      });
      return { result: { url: navigation.session.currentUrl }, page: navigation.page };
    }
    if (input.action === 'screenshot') {
      const reference = await screenshot(ownerId, sessionId);
      return { result: reference, page: null };
    }
    if (input.action === 'inspect') {
      return { result: null, page: await inspect(ownerId, sessionId) };
    }
    assertLocator(input.locator);
    const classification = classifyPageInteraction(input.action, session.scope, input.value);
    if (classification.approvalRequired) {
      throw new AuthorizationError(
        'This interaction requires a browser workflow approval bound to the exact action and target.',
      );
    }
    const runtimeSession = await activeRuntime(session);
    publish(WATERFLOW_TOPICS.browserInteractionStarted, {
      sessionId: session.id,
      ownerId,
      action: input.action,
    });
    let result: { url?: string; title?: string; status?: number; actual?: string };
    try {
      result = await send<typeof result>(
        runtimeSession,
        {
          type: 'act',
          action: input.action,
          locator: input.locator,
          value: input.value,
          option: input.option,
          waitFor: input.waitFor,
          timeoutMs: input.timeoutMs ?? session.resourceLimits.actionTimeoutMs,
        },
        (input.timeoutMs ?? session.resourceLimits.actionTimeoutMs) + 5_000,
      );
    } catch (error) {
      publish(WATERFLOW_TOPICS.browserInteractionFailed, {
        sessionId: session.id,
        ownerId,
        action: input.action,
        message: error instanceof Error ? error.message : 'The interaction failed.',
      });
      throw error;
    }
    const updated = await updateActivity(session, result);
    publish(WATERFLOW_TOPICS.browserInteractionCompleted, {
      sessionId: session.id,
      ownerId,
      action: input.action,
      status: result.status ?? null,
    });
    return { result, page: await inspectRuntime(updated, runtimeSession) };
  }

  async function screenshot(ownerId: string, sessionId: string): Promise<BrowserEvidenceReference> {
    const session = await requireSession(ownerId, sessionId);
    const runtimeSession = await activeRuntime(session);
    const name = `session-${Date.now()}.png`;
    const result = await send<{ path: string; hash: string; bytes: number }>(
      runtimeSession,
      { type: 'screenshot', name, fullPage: true },
      session.resourceLimits.navigationTimeoutMs,
    );
    const reference: BrowserEvidenceReference = {
      id: `${session.id}/${result.path}`,
      kind: 'screenshot',
      path: `${session.id}/${result.path}`,
      hash: result.hash,
      createdAt: now().toISOString(),
    };
    publish(WATERFLOW_TOPICS.browserEvidenceCreated, {
      sessionId: session.id,
      ownerId,
      evidenceId: reference.id,
      bytes: result.bytes,
    });
    return reference;
  }

  async function stop(
    ownerId: string,
    sessionId: string,
    status: 'stopped' | 'revoked' = 'stopped',
  ): Promise<BrowserSessionRecord> {
    const session = await requireSession(ownerId, sessionId);
    const runtimeSession = sessions.get(session.id);
    if (runtimeSession) await runtimeSession.stop().catch(() => undefined);
    sessions.delete(session.id);
    sessionUrls.delete(session.id);
    sessionPrefixes.delete(session.id);
    await runtime.stop(session.id).catch(() => undefined);
    const updated = await repository.updateSession(ownerId, session.id, {
      status,
      stoppedAt: now().toISOString(),
      revokedAt: status === 'revoked' ? now().toISOString() : session.revokedAt,
      lastActivityAt: now().toISOString(),
    });
    publish(WATERFLOW_TOPICS.browserSessionStopped, {
      sessionId: session.id,
      ownerId,
      status,
      correlationId: session.correlationId,
    });
    return updated ?? session;
  }

  async function createWorkflow(
    ownerId: string,
    input: CreateWorkflowInput,
  ): Promise<BrowserWorkflowDetail> {
    const session = await requireSession(ownerId, input.sessionId);
    if (!ACTIVE_SESSION_STATES.has(session.status) || session.status === 'starting') {
      throw new ConflictError('The browser session is not ready.');
    }
    const env = getServerEnv();
    if (input.steps.length > env.A_E_BROWSER_MAX_WORKFLOW_STEPS) {
      throw new ValidationError('The browser workflow has too many steps.');
    }
    let risk: BrowserWorkflowRecord['risk'] = 'low';
    let approvalRequired = false;
    const steps = input.steps.map((step) => {
      assertAllowedAction(step.action);
      assertLocator(step.locator);
      if (step.action === 'navigate') {
        if (!step.url) throw new ValidationError('Navigation steps require a URL.');
        targetMatchesPolicy(step.url, {
          scope: session.scope,
          allowedOrigin: session.executionPolicy.allowedOrigin,
          allowedPathPrefix: session.executionPolicy.allowedPathPrefix,
          allowExternal: session.scope === 'external' && env.A_E_BROWSER_ALLOW_EXTERNAL,
        });
      }
      const classification = classifyStep(step, session.scope);
      risk = maxRisk(risk, classification.risk);
      approvalRequired ||= step.approvalRequired || classification.approvalRequired;
      return {
        ...step,
        expected: normalizeExpectedOutcomes(step.expected, session.executionPolicy.allowedOrigin),
        risk: classification.risk,
        approvalRequired: step.approvalRequired || classification.approvalRequired,
      };
    });
    const expectedOutcomes = normalizeExpectedOutcomes(
      input.expectedOutcomes,
      session.executionPolicy.allowedOrigin,
    );
    const createdAt = now().toISOString();
    const workflow: BrowserWorkflowRecord = {
      id: randomUUID(),
      ownerId,
      sessionId: session.id,
      workspaceId: session.workspaceId,
      previewId: session.previewId,
      description: input.description,
      targetOrigin: session.targetOrigin,
      status: approvalRequired ? 'awaiting_approval' : 'ready',
      risk,
      approvalRequired,
      timeoutMs: input.timeoutMs,
      steps,
      expectedOutcomes,
      correlationId: randomUUID(),
      createdAt,
      updatedAt: createdAt,
      startedAt: null,
      completedAt: null,
    };
    await repository.createWorkflow(workflow);
    if (approvalRequired) {
      const approval: BrowserApprovalRecord = {
        id: randomUUID(),
        ownerId,
        workflowId: workflow.id,
        action: BROWSER_APPROVAL_ACTION,
        payloadHash: workflowApprovalHash(workflow),
        status: 'pending',
        requestedAt: createdAt,
        decidedAt: null,
        expiresAt: new Date(Date.parse(createdAt) + 60 * 60_000).toISOString(),
        consumedAt: null,
        reason: null,
      };
      await repository.createApproval(approval);
      publish(WATERFLOW_TOPICS.browserApprovalRequired, {
        workflowId: workflow.id,
        ownerId,
        approvalId: approval.id,
        risk,
      });
    }
    publish(WATERFLOW_TOPICS.browserWorkflowCreated, {
      workflowId: workflow.id,
      ownerId,
      sessionId: session.id,
      risk,
      approvalRequired,
    });
    return getWorkflow(ownerId, workflow.id);
  }

  async function getWorkflow(ownerId: string, workflowId: string): Promise<BrowserWorkflowDetail> {
    const workflow = await repository.getWorkflow(ownerId, workflowId);
    if (!workflow) throw new NotFoundError('The browser workflow was not found.');
    const [approvals, runs] = await Promise.all([
      repository.listApprovals(ownerId, workflowId),
      repository.listRuns(ownerId, workflowId),
    ]);
    return {
      ...workflow,
      approvals,
      runs,
      latestRun: runs[0] ?? null,
    };
  }

  async function approveWorkflow(
    ownerId: string,
    workflowId: string,
    decision: 'approve' | 'reject',
    reason?: string,
  ): Promise<BrowserWorkflowDetail> {
    const workflow = await repository.getWorkflow(ownerId, workflowId);
    if (!workflow) throw new NotFoundError('The browser workflow was not found.');
    const approvals = await repository.listApprovals(ownerId, workflowId);
    const pending = approvals.find((approval) => approval.status === 'pending');
    if (!pending) throw new ConflictError('This workflow is not awaiting approval.');
    const decidedAt = now().toISOString();
    if (decision === 'reject') {
      await repository.updateApproval(ownerId, pending.id, {
        status: 'rejected',
        decidedAt,
        reason: reason ?? null,
      });
      await repository.updateWorkflow(ownerId, workflowId, {
        status: 'cancelled',
        completedAt: decidedAt,
      });
      publish(WATERFLOW_TOPICS.browserApprovalRejected, {
        workflowId,
        ownerId,
        approvalId: pending.id,
      });
      return getWorkflow(ownerId, workflowId);
    }
    await repository.updateApproval(ownerId, pending.id, {
      status: 'approved',
      decidedAt,
      reason: reason ?? null,
    });
    await repository.updateWorkflow(ownerId, workflowId, { status: 'ready' });
    publish(WATERFLOW_TOPICS.browserApprovalGranted, {
      workflowId,
      ownerId,
      approvalId: pending.id,
    });
    return getWorkflow(ownerId, workflowId);
  }

  async function executeWorkflow(
    ownerId: string,
    workflowId: string,
  ): Promise<BrowserWorkflowDetail> {
    const workflow = await repository.getWorkflow(ownerId, workflowId);
    if (!workflow) throw new NotFoundError('The browser workflow was not found.');
    if (runningWorkflows.has(workflowId)) {
      throw new ConflictError('This browser workflow is already running.');
    }
    if (!['ready', 'awaiting_approval'].includes(workflow.status)) {
      throw new ConflictError('This browser workflow is not ready to execute.');
    }
    const session = await requireSession(ownerId, workflow.sessionId);
    if (!['ready', 'busy'].includes(session.status)) {
      throw new ConflictError('The browser session is not ready.');
    }
    const runtimeSession = await activeRuntime(session);
    const approvalHash = workflowApprovalHash(workflow);
    if (workflow.approvalRequired) {
      const approvals = await repository.listApprovals(ownerId, workflowId);
      const approval =
        approvals.find((entry) => entry.status === 'approved') ??
        approvals.find((entry) => entry.status === 'pending') ??
        null;
      assertBrowserApprovalUsable(approval, approvalHash, now());
      await repository.updateApproval(ownerId, approval.id, {
        status: 'consumed',
        consumedAt: now().toISOString(),
      });
    }
    runningWorkflows.add(workflowId);
    cancelledWorkflows.delete(workflowId);
    const startedAt = now().toISOString();
    await repository.updateWorkflow(ownerId, workflowId, {
      status: 'running',
      startedAt,
    });
    await repository.updateSession(ownerId, session.id, { status: 'busy' });
    const run: BrowserWorkflowRunRecord = {
      id: randomUUID(),
      workflowId,
      ownerId,
      sessionId: session.id,
      status: 'running',
      startedAt,
      completedAt: null,
      stepResults: [],
      assertions: [],
      console: [],
      network: [],
      pageErrors: [],
      accessibility: [],
      evidence: [],
      finalUrl: null,
      finalTitle: null,
      failureReason: null,
      correlationId: randomUUID(),
    };
    await repository.createRun(run);
    publish(WATERFLOW_TOPICS.browserWorkflowStarted, {
      workflowId,
      ownerId,
      runId: run.id,
      sessionId: session.id,
    });

    const stepResults: BrowserActionEvidence[] = [];
    const assertions: BrowserAssertionResult[] = [];
    const consoleEvents: BrowserPageSnapshot['console'] = [];
    const networkEvents: BrowserPageSnapshot['network'] = [];
    const pageErrors: string[] = [];
    const accessibility: BrowserPageSnapshot['accessibility'] = [];
    const evidenceRefs: BrowserEvidenceReference[] = [];
    let failed = false;
    let blocked = false;
    let cancelled = false;
    let finalUrl: string | null = session.currentUrl;
    let finalTitle: string | null = session.currentTitle;

    const collect = (result: {
      console?: BrowserPageSnapshot['console'];
      network?: BrowserPageSnapshot['network'];
      pageErrors?: string[];
      accessibility?: BrowserPageSnapshot['accessibility'];
      url?: string;
      title?: string;
    }) => {
      consoleEvents.push(...(result.console ?? []));
      networkEvents.push(...(result.network ?? []));
      pageErrors.push(...(result.pageErrors ?? []));
      accessibility.push(...(result.accessibility ?? []));
      if (result.url) finalUrl = redactUrl(result.url);
      if (result.title) finalTitle = result.title;
    };

    for (const step of workflow.steps) {
      if (cancelledWorkflows.has(workflowId)) {
        cancelled = true;
        stepResults.push({
          stepKey: step.key,
          action: step.action,
          status: 'skipped',
          startedAt: now().toISOString(),
          completedAt: now().toISOString(),
          durationMs: 0,
          target: stepTarget(step),
          actual: 'Cancelled before this step started.',
          failureReason: null,
          screenshot: null,
        });
        continue;
      }
      const stepStarted = Date.now();
      const startedIso = now().toISOString();
      try {
        let actual: string | null = null;
        if (step.action === 'navigate') {
          const result = await send<{ url: string; title: string; status: number | null }>(
            runtimeSession,
            {
              type: 'navigate',
              url: step.url,
              timeoutMs: step.timeoutMs,
            },
            step.timeoutMs + 5_000,
          );
          actual = `HTTP ${result.status ?? 'unknown'} at ${redactUrl(result.url)}`;
          collect(result);
        } else if (step.action === 'inspect') {
          const result = await send<{
            page: BrowserPageSnapshot['page'];
            console: BrowserPageSnapshot['console'];
            network: BrowserPageSnapshot['network'];
            pageErrors: string[];
            accessibility: BrowserPageSnapshot['accessibility'];
          }>(runtimeSession, { type: 'inspect' }, step.timeoutMs + 5_000);
          actual = `Inspected ${result.page.title || 'untitled page'}.`;
          collect({
            console: result.console,
            network: result.network,
            pageErrors: result.pageErrors,
            accessibility: result.accessibility,
            url: result.page.url,
            title: result.page.title,
          });
        } else if (step.action === 'screenshot') {
          const name = `workflow-${workflow.id.slice(0, 8)}-${step.key}.png`;
          const result = await send<{ path: string; hash: string; bytes: number }>(
            runtimeSession,
            { type: 'screenshot', name, fullPage: true },
            step.timeoutMs + 5_000,
          );
          const reference: BrowserEvidenceReference = {
            id: `${session.id}/${result.path}`,
            kind: 'screenshot',
            path: `${session.id}/${result.path}`,
            hash: result.hash,
            createdAt: now().toISOString(),
          };
          evidenceRefs.push(reference);
          actual = `Captured ${reference.path}.`;
        } else if (step.action === 'wait') {
          const result = await send<{ url: string; title: string }>(
            runtimeSession,
            {
              type: 'act',
              action: 'wait',
              waitFor: step.waitFor,
              locator: step.locator,
              value: step.value,
              timeoutMs: step.timeoutMs,
            },
            step.timeoutMs + 5_000,
          );
          actual = 'Wait condition satisfied.';
          collect(result);
        } else {
          const result = await send<{ actual: string; url: string; title: string }>(
            runtimeSession,
            {
              type: 'act',
              action: step.action,
              locator: step.locator,
              value: step.value,
              option: step.option,
              timeoutMs: step.timeoutMs,
            },
            step.timeoutMs + 5_000,
          );
          actual = result.actual ?? null;
          collect(result);
        }

        let stepFailed = false;
        if (step.expected.length > 0) {
          const asserted = await send<{
            results: BrowserAssertionResult[];
            console: BrowserPageSnapshot['console'];
            network: BrowserPageSnapshot['network'];
            pageErrors: string[];
            url?: string;
            title?: string;
          }>(runtimeSession, { type: 'assert', outcomes: step.expected }, step.timeoutMs + 5_000);
          assertions.push(...asserted.results);
          collect(asserted);
          stepFailed = asserted.results.some((entry) => !entry.passed);
        }
        stepResults.push({
          stepKey: step.key,
          action: step.action,
          status: stepFailed ? 'failed' : 'passed',
          startedAt: startedIso,
          completedAt: now().toISOString(),
          durationMs: Date.now() - stepStarted,
          target: stepTarget(step),
          actual,
          failureReason: stepFailed ? 'One or more expected outcomes did not match.' : null,
          screenshot: null,
        });
        if (stepFailed) failed = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The browser step failed.';
        stepResults.push({
          stepKey: step.key,
          action: step.action,
          status: 'failed',
          startedAt: startedIso,
          completedAt: now().toISOString(),
          durationMs: Date.now() - stepStarted,
          target: stepTarget(step),
          actual: null,
          failureReason: redactText(message),
          screenshot: null,
        });
        failed = true;
        if (message.toLowerCase().includes('outside the allowed scope')) blocked = true;
      }
      if ((failed || blocked) && !step.continueOnFailure) break;
    }

    if (!cancelled && workflow.expectedOutcomes.length > 0) {
      try {
        const asserted = await send<{
          results: BrowserAssertionResult[];
          console: BrowserPageSnapshot['console'];
          network: BrowserPageSnapshot['network'];
          pageErrors: string[];
          url?: string;
          title?: string;
        }>(
          runtimeSession,
          { type: 'assert', outcomes: workflow.expectedOutcomes },
          workflow.timeoutMs,
        );
        assertions.push(...asserted.results);
        collect(asserted);
        if (asserted.results.some((entry) => !entry.passed)) failed = true;
      } catch (error) {
        failed = true;
        pageErrors.push(
          error instanceof Error ? redactText(error.message) : 'Final assertions failed.',
        );
      }
    }

    if (!cancelled) {
      try {
        const name = `workflow-${workflow.id.slice(0, 8)}-final.png`;
        const result = await send<{ path: string; hash: string; bytes: number }>(
          runtimeSession,
          { type: 'screenshot', name, fullPage: true },
          workflow.timeoutMs,
        );
        evidenceRefs.push({
          id: `${session.id}/${result.path}`,
          kind: 'screenshot',
          path: `${session.id}/${result.path}`,
          hash: result.hash,
          createdAt: now().toISOString(),
        });
      } catch {
        // A final screenshot is evidence, not a reason to claim a different verification result.
      }
    }

    const status: BrowserWorkflowRunRecord['status'] = cancelled
      ? 'cancelled'
      : blocked
        ? 'blocked'
        : failed
          ? 'failed'
          : assertions.length === 0
            ? 'partially_verified'
            : 'passed';
    const completedAt = now().toISOString();
    const updatedRun = await repository.updateRun(ownerId, run.id, {
      status,
      completedAt,
      stepResults,
      assertions,
      console: consoleEvents,
      network: networkEvents,
      pageErrors,
      accessibility,
      evidence: evidenceRefs,
      finalUrl,
      finalTitle,
      failureReason: failed
        ? 'One or more browser expectations failed.'
        : cancelled
          ? 'The workflow was cancelled.'
          : blocked
            ? 'A navigation or action was blocked by policy.'
            : null,
    });
    await repository.updateWorkflow(ownerId, workflowId, {
      status:
        status === 'passed'
          ? 'passed'
          : status === 'cancelled'
            ? 'cancelled'
            : status === 'blocked'
              ? 'blocked'
              : status === 'partially_verified'
                ? 'partially_verified'
                : 'failed',
      completedAt,
    });
    await repository.updateSession(ownerId, session.id, { status: 'ready' });
    runningWorkflows.delete(workflowId);
    cancelledWorkflows.delete(workflowId);
    if (status === 'passed' || status === 'partially_verified') {
      publish(WATERFLOW_TOPICS.browserWorkflowCompleted, {
        workflowId,
        ownerId,
        runId: run.id,
        status,
      });
    } else {
      publish(WATERFLOW_TOPICS.browserWorkflowFailed, {
        workflowId,
        ownerId,
        runId: run.id,
        status,
        reason: updatedRun?.failureReason ?? null,
      });
    }
    return getWorkflow(ownerId, workflowId);
  }

  async function cancelWorkflow(
    ownerId: string,
    workflowId: string,
  ): Promise<BrowserWorkflowDetail> {
    const workflow = await repository.getWorkflow(ownerId, workflowId);
    if (!workflow) throw new NotFoundError('The browser workflow was not found.');
    if (TERMINAL_WORKFLOW_STATES.has(workflow.status)) return getWorkflow(ownerId, workflowId);
    cancelledWorkflows.add(workflowId);
    if (runningWorkflows.has(workflowId)) {
      await repository.updateWorkflow(ownerId, workflowId, { status: 'cancelled' });
    } else {
      await repository.updateWorkflow(ownerId, workflowId, {
        status: 'cancelled',
        completedAt: now().toISOString(),
      });
    }
    return getWorkflow(ownerId, workflowId);
  }

  return {
    async status() {
      const [runtimeStatus, sessionsCount, workflowsCount] = await Promise.all([
        runtime.status(),
        repository.listActiveSessions(),
        repository.countActiveWorkflows(),
      ]);
      return {
        state: runtimeStatus.state,
        detail: runtimeStatus.detail,
        provider: 'docker',
        image: runtimeStatus.image,
        browserVersion: runtimeStatus.browserVersion,
        isolation: runtimeStatus.isolation,
        activeSessions: sessionsCount.length,
        activeWorkflows: workflowsCount,
      };
    },
    createSession,
    async listSessions(ownerId, options = {}) {
      return repository.listSessions(ownerId, options);
    },
    async getSession(ownerId, sessionId) {
      return requireSession(ownerId, sessionId);
    },
    navigate,
    inspect,
    act,
    screenshot,
    stop: (ownerId, sessionId) => stop(ownerId, sessionId, 'stopped'),
    revoke: (ownerId, sessionId) => stop(ownerId, sessionId, 'revoked'),
    async sweep() {
      const expired = await repository.listExpiredSessions(now().toISOString());
      for (const session of expired) await expireSession(session);
      return expired.length;
    },
    createWorkflow,
    async listWorkflows(ownerId, options = {}) {
      return repository.listWorkflows(ownerId, options);
    },
    getWorkflow,
    approveWorkflow,
    executeWorkflow,
    cancelWorkflow,
    async readEvidence(ownerId, evidencePath) {
      const [sessionId] = evidencePath.split('/');
      if (!sessionId) throw new ValidationError('The evidence path is malformed.');
      const session = await repository.getSession(ownerId, sessionId);
      if (!session) throw new NotFoundError('The browser session was not found.');
      const result = await evidence.read(ownerId, evidencePath);
      return { buffer: result.buffer, contentType: result.contentType };
    },
  };
}

let service: BrowserService | null = null;

export function getBrowserService(): BrowserService {
  service ??= createBrowserService();
  return service;
}

export function resetBrowserServiceForTests(): void {
  service = null;
}

export function browserLogger(): typeof logger {
  return logger;
}
