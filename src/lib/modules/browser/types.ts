export const BROWSER_SESSION_STATUSES = [
  'starting',
  'ready',
  'busy',
  'stopped',
  'expired',
  'revoked',
  'failed',
] as const;
export type BrowserSessionStatus = (typeof BROWSER_SESSION_STATUSES)[number];

export const BROWSER_WORKFLOW_STATUSES = [
  'draft',
  'awaiting_approval',
  'ready',
  'running',
  'passed',
  'failed',
  'partially_verified',
  'blocked',
  'cancelled',
  'expired',
] as const;
export type BrowserWorkflowStatus = (typeof BROWSER_WORKFLOW_STATUSES)[number];

export const BROWSER_RUN_STATUSES = [
  'running',
  'passed',
  'failed',
  'partially_verified',
  'blocked',
  'cancelled',
  'expired',
] as const;
export type BrowserRunStatus = (typeof BROWSER_RUN_STATUSES)[number];

export const BROWSER_ACTIONS = [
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
] as const;
export type BrowserAction = (typeof BROWSER_ACTIONS)[number];

export const BROWSER_RISKS = ['low', 'medium', 'high', 'critical'] as const;
export type BrowserRisk = (typeof BROWSER_RISKS)[number];

export const BROWSER_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'consumed',
  'invalidated',
] as const;
export type BrowserApprovalStatus = (typeof BROWSER_APPROVAL_STATUSES)[number];

export type BrowserScope = 'preview' | 'external';

export interface BrowserViewport {
  name: string;
  width: number;
  height: number;
}

export interface BrowserLocator {
  strategy: 'role' | 'label' | 'placeholder' | 'testId' | 'css';
  role?: string;
  name?: string;
  value?: string;
  exact?: boolean;
  index?: number;
}

export interface BrowserExpectedOutcome {
  type:
    | 'url_contains'
    | 'url_matches'
    | 'title_contains'
    | 'text_visible'
    | 'text_absent'
    | 'element_visible'
    | 'element_hidden'
    | 'element_count'
    | 'value_equals'
    | 'console_no_errors'
    | 'network_no_failures'
    | 'http_status';
  value?: string;
  count?: number;
  locator?: BrowserLocator;
}

export interface BrowserStep {
  key: string;
  action: BrowserAction;
  description: string;
  locator?: BrowserLocator;
  value?: string;
  option?: { label?: string; value?: string };
  url?: string;
  waitFor?: {
    type: 'url' | 'text' | 'visible' | 'hidden' | 'timeout';
    value?: string;
    locator?: BrowserLocator;
  };
  expected: BrowserExpectedOutcome[];
  timeoutMs: number;
  risk: BrowserRisk;
  approvalRequired: boolean;
  continueOnFailure: boolean;
}

export interface BrowserResourceLimits {
  memoryMb: number;
  cpuLimit: number;
  pidsLimit: number;
  ttlMinutes: number;
  navigationTimeoutMs: number;
  actionTimeoutMs: number;
}

export interface BrowserExecutionPolicy {
  scope: BrowserScope;
  allowedOrigin: string;
  allowedPathPrefix: string;
  network: 'host-preview' | 'bridge';
  allowExternal: false;
  allowDownloads: false;
  allowUploads: false;
  blockPrivateNetwork: true;
  blockMetadataEndpoints: true;
  maxSteps: number;
  maxPageElements: number;
  maxTextChars: number;
  maxConsoleEvents: number;
  maxNetworkEvents: number;
}

export interface BrowserSessionRecord {
  id: string;
  ownerId: string;
  workspaceId: string | null;
  previewId: string | null;
  browserType: 'chromium';
  browserVersion: string | null;
  status: BrowserSessionStatus;
  scope: BrowserScope;
  targetOrigin: string;
  executionPolicy: BrowserExecutionPolicy;
  resourceLimits: BrowserResourceLimits;
  runtimeIdentifier: string | null;
  currentUrl: string | null;
  currentTitle: string | null;
  failureReason: string | null;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  expiresAt: string;
  stoppedAt: string | null;
  revokedAt: string | null;
}

export interface BrowserWorkflowRecord {
  id: string;
  ownerId: string;
  sessionId: string;
  workspaceId: string | null;
  previewId: string | null;
  description: string;
  targetOrigin: string;
  status: BrowserWorkflowStatus;
  risk: BrowserRisk;
  approvalRequired: boolean;
  timeoutMs: number;
  steps: BrowserStep[];
  expectedOutcomes: BrowserExpectedOutcome[];
  correlationId: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface BrowserApprovalRecord {
  id: string;
  ownerId: string;
  workflowId: string;
  action: 'browser.workflow.execute';
  payloadHash: string;
  status: BrowserApprovalStatus;
  requestedAt: string;
  decidedAt: string | null;
  expiresAt: string;
  consumedAt: string | null;
  reason: string | null;
}

export interface BrowserPageHeading {
  level: number;
  text: string;
}

export interface BrowserPageElement {
  tag: string;
  role: string | null;
  name: string;
  text: string;
  href: string | null;
  type: string | null;
  label: string | null;
  placeholder: string | null;
  ariaLabel: string | null;
  ariaLabelledBy: string | null;
  disabled: boolean;
  sensitive: boolean;
  locator: BrowserLocator;
}

export interface BrowserPageTable {
  caption: string | null;
  headers: string[];
  rowCount: number;
}

export interface BrowserPageInfo {
  url: string;
  title: string;
  language: string | null;
  visibleText: string;
  headings: BrowserPageHeading[];
  links: BrowserPageElement[];
  buttons: BrowserPageElement[];
  inputs: BrowserPageElement[];
  selects: BrowserPageElement[];
  checkboxes: BrowserPageElement[];
  radios: BrowserPageElement[];
  landmarks: BrowserPageElement[];
  dialogs: BrowserPageElement[];
  tables: BrowserPageTable[];
  counts: {
    links: number;
    buttons: number;
    inputs: number;
    selects: number;
    checkboxes: number;
    radios: number;
    dialogs: number;
    tables: number;
  };
  truncated: boolean;
  collectedAt: string;
}

export interface BrowserConsoleEvent {
  type: 'error' | 'warning';
  text: string;
  location: string | null;
  pageUrl: string;
  at: string;
}

export interface BrowserNetworkEvent {
  method: string;
  url: string;
  status: number | null;
  resourceType: string;
  failure: string | null;
  durationMs: number | null;
  at: string;
}

export interface BrowserAccessibilityFinding {
  rule:
    | 'document-language'
    | 'missing-accessible-name'
    | 'missing-form-label'
    | 'heading-order'
    | 'image-alt'
    | 'dialog-name'
    | 'focus-visible';
  severity: 'info' | 'warning' | 'serious';
  element: string;
  evidence: string;
  suggestedCorrection: string;
  automated: true;
}

export interface BrowserPageSnapshot {
  page: BrowserPageInfo;
  console: BrowserConsoleEvent[];
  pageErrors: string[];
  network: BrowserNetworkEvent[];
  accessibility: BrowserAccessibilityFinding[];
  screenshot: BrowserEvidenceReference | null;
}

export interface BrowserActionEvidence {
  stepKey: string;
  action: BrowserAction;
  status: 'passed' | 'failed' | 'skipped';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  target: string | null;
  actual: string | null;
  failureReason: string | null;
  screenshot: BrowserEvidenceReference | null;
}

export interface BrowserEvidenceReference {
  id: string;
  kind: 'screenshot' | 'report';
  path: string;
  hash: string;
  createdAt: string;
}

export interface BrowserAssertionResult {
  expected: BrowserExpectedOutcome;
  passed: boolean;
  actual: string;
  detail: string | null;
}

export interface BrowserWorkflowRunRecord {
  id: string;
  workflowId: string;
  ownerId: string;
  sessionId: string;
  status: BrowserRunStatus;
  startedAt: string;
  completedAt: string | null;
  stepResults: BrowserActionEvidence[];
  assertions: BrowserAssertionResult[];
  console: BrowserConsoleEvent[];
  network: BrowserNetworkEvent[];
  pageErrors: string[];
  accessibility: BrowserAccessibilityFinding[];
  evidence: BrowserEvidenceReference[];
  finalUrl: string | null;
  finalTitle: string | null;
  failureReason: string | null;
  correlationId: string;
}

export interface BrowserSessionSummary extends BrowserSessionRecord {
  activeWorkflowCount: number;
}

export interface BrowserWorkflowDetail extends BrowserWorkflowRecord {
  approvals: BrowserApprovalRecord[];
  runs: BrowserWorkflowRunRecord[];
  latestRun: BrowserWorkflowRunRecord | null;
}

export interface BrowserStatus {
  state: 'ready' | 'blocked';
  detail: string;
  provider: 'docker';
  image: string;
  browserVersion: string | null;
  isolation: string[];
  activeSessions: number;
  activeWorkflows: number;
}
