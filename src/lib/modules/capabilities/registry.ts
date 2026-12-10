import type { ProviderStatus } from '@/lib/modules/intelligence';
import type { SkillCapabilitySummary } from '@/lib/modules/skillforge/catalog';

import { CLOUD_OPERATIONS, CLOUD_SERVICES } from '@/lib/modules/google-cloud/catalog';
import { DIGITAL_OPERATIONS } from '@/lib/modules/google-digital/catalog';
import { PERSONAL_OPERATIONS, personalServiceById } from '@/lib/modules/google-personal/catalog';

import type { CapabilityRecord, CapabilityStatus } from './types';

export interface CapabilityContext {
  provider: ProviderStatus;
  storageReady: boolean;
  memoryReady?: boolean;
  documentsReady?: boolean;
  driveConfigured?: boolean;
  driveState?: string;
  googleConfigured?: boolean;
  workspace?: {
    readyServiceIds?: string[];
    verifiedServiceIds?: string[];
  };
  personal?: {
    readyServiceIds?: string[];
    verifiedServiceIds?: string[];
  };
  cloud?: {
    readyServiceIds?: string[];
    verifiedServiceIds?: string[];
    readyOperationIds?: string[];
    operationsCredentialConfigured?: boolean;
  };
  digital?: {
    readyProviderIds?: string[];
    verifiedProviderIds?: string[];
    readyOperationIds?: string[];
    adsDeveloperTokenConfigured?: boolean;
    mapsApiKeyConfigured?: boolean;
  };
  development?: {
    storageReady: boolean;
    commandReady: boolean;
    previewState: string;
    dependencyReady?: boolean;
    serviceReady?: boolean;
  };
  browser?: {
    runtimeReady: boolean;
  };
  research?: {
    storageReady: boolean;
    searchConfigured: boolean;
    searchVerified: boolean;
    searchAvailable: boolean;
  };
  jobs?: {
    storageReady: boolean;
    workerState: 'running' | 'disabled' | 'error';
  };
  knowledge?: {
    semanticState?:
      'unconfigured' | 'configured_unverified' | 'connected' | 'degraded' | 'unavailable';
    semanticOperational?: boolean;
    relationshipsReady?: boolean;
    contextReady?: boolean;
  };
  skills?: {
    records?: SkillCapabilitySummary[];
  };
  multimodal?: {
    imageState: string;
    imageConfigured: boolean;
    imageAvailable: boolean;
    imageVerified: boolean;
    imageModel: string;
    editModel: string | null;
    storageReady: boolean;
  };
  video?: {
    storageReady: boolean;
    ttsConfigured: boolean;
    ttsVerified: boolean;
    derivedStorageReady: boolean;
  };
  three?: {
    storageReady: boolean;
    providerUsable: boolean;
  };
  game?: {
    storageReady: boolean;
    providerUsable: boolean;
    bundleReady: boolean;
  };
  credentials?: {
    storageReady: boolean;
    encryptionConfigured: boolean;
    configuredProviders: number;
    verifiedProviders: number;
  };
  email?: {
    storageReady: boolean;
    oauthConfigured: boolean;
    encryptionConfigured: boolean;
    connectedAccounts: number;
    verifiedAccounts: number;
    discoveryCount: number;
    jobsReady: boolean;
  };
  business?: {
    storageReady: boolean;
    researchAvailable: boolean;
    researchVerified: boolean;
    providerUsable: boolean;
  };
  operations?: { storageReady: boolean };
  execution?: { storageReady: boolean; enabledActions: number; workerState: string };
  growth?: { storageReady: boolean; campaignCount: number; externalChannelsAvailable: number };
}

function providerStatus(context: CapabilityContext): CapabilityStatus {
  if (context.provider.state === 'connected') return 'operational';
  if (context.provider.state === 'unconfigured') return 'unavailable';
  return 'configured_unverified';
}

/**
 * The single source of truth for what A E can actually do. New capabilities
 * are registered here with the test evidence that proves them; planned work is
 * never listed as operational.
 */
export function listCapabilities(context: CapabilityContext): CapabilityRecord[] {
  const provider = providerStatus(context);
  const providerRunnable = provider === 'operational';
  const memoryReady = context.memoryReady ?? context.storageReady;
  const documentsReady = context.documentsReady ?? context.storageReady;
  const driveConfigured = context.driveConfigured === true;
  const driveConnected = context.driveState === 'connected';
  const googleConfigured = context.googleConfigured === true;
  const workspaceReady = new Set(context.workspace?.readyServiceIds ?? []);
  const workspaceVerified = new Set(context.workspace?.verifiedServiceIds ?? []);
  const personalReady = new Set(context.personal?.readyServiceIds ?? []);
  const personalVerified = new Set(context.personal?.verifiedServiceIds ?? []);
  const cloudReadyOperations = new Set(context.cloud?.readyOperationIds ?? []);
  const cloudVerifiedServices = new Set(context.cloud?.verifiedServiceIds ?? []);
  const digitalReadyOperations = new Set(context.digital?.readyOperationIds ?? []);
  const digitalVerifiedProviders = new Set(context.digital?.verifiedProviderIds ?? []);
  const memoryStatus: CapabilityStatus = memoryReady ? 'operational' : 'unavailable';
  const planningStatus: CapabilityStatus = context.storageReady ? 'operational' : 'unavailable';
  const developmentStorage = context.development?.storageReady === true;
  const developmentCommands = context.development?.commandReady === true;
  const developmentStatus: CapabilityStatus = developmentStorage ? 'operational' : 'unavailable';
  const developmentCommandStatus: CapabilityStatus = developmentCommands
    ? 'operational'
    : developmentStorage
      ? 'configured_unverified'
      : 'unavailable';
  const previewReady = context.development?.previewState === 'ready';
  const previewStatus: CapabilityStatus = previewReady
    ? 'operational'
    : developmentStorage
      ? 'configured_unverified'
      : 'unavailable';
  const dependencyReady = context.development?.dependencyReady === true;
  const dependencyStatus: CapabilityStatus = dependencyReady
    ? 'operational'
    : developmentStorage
      ? 'configured_unverified'
      : 'unavailable';
  const serviceReady = context.development?.serviceReady === true;
  const serviceStatus: CapabilityStatus = serviceReady
    ? 'operational'
    : developmentStorage
      ? 'configured_unverified'
      : 'unavailable';
  const browserReady = context.browser?.runtimeReady === true;
  const browserStatus: CapabilityStatus = browserReady
    ? 'operational'
    : context.storageReady
      ? 'configured_unverified'
      : 'unavailable';
  const browserPlanStatus: CapabilityStatus = browserReady
    ? provider
    : context.storageReady
      ? 'configured_unverified'
      : 'unavailable';
  const researchReady = context.research?.storageReady === true;
  const researchStatus: CapabilityStatus = researchReady ? 'operational' : 'unavailable';
  const researchSearchAvailable = context.research?.searchAvailable === true;
  const researchSearchStatus: CapabilityStatus = researchSearchAvailable
    ? 'operational'
    : context.research?.searchConfigured
      ? 'configured_unverified'
      : 'unavailable';
  const knowledgeReady = context.knowledge?.contextReady ?? memoryReady;
  const knowledgeGraphReady = context.knowledge?.relationshipsReady ?? memoryReady;
  const semanticOperational = context.knowledge?.semanticOperational === true;
  const multimodal = context.multimodal;
  const imageGenerationStatus: CapabilityStatus = !multimodal?.imageConfigured
    ? 'unavailable'
    : multimodal.imageAvailable && multimodal.imageVerified
      ? 'operational'
      : 'configured_unverified';
  const imageEditingStatus: CapabilityStatus = !multimodal?.editModel
    ? 'unavailable'
    : imageGenerationStatus;
  const transcriptionStatus: CapabilityStatus =
    multimodal?.storageReady && provider === 'operational'
      ? 'operational'
      : multimodal?.storageReady
        ? 'configured_unverified'
        : 'unavailable';
  const video = context.video;
  const serverNarrationStatus: CapabilityStatus = !video?.ttsConfigured
    ? 'unavailable'
    : video.ttsVerified
      ? 'operational'
      : 'configured_unverified';
  const browserNarrationStatus: CapabilityStatus = video?.storageReady
    ? 'operational'
    : 'unavailable';
  const videoProductionStatus: CapabilityStatus = video?.derivedStorageReady
    ? 'operational'
    : 'unavailable';
  const threeStatus: CapabilityStatus = context.three?.storageReady ? 'operational' : 'unavailable';
  const gameStatus: CapabilityStatus = context.game?.storageReady ? 'operational' : 'unavailable';
  const gameAssistantStatus: CapabilityStatus = !context.game?.storageReady
    ? 'unavailable'
    : context.game.providerUsable
      ? 'operational'
      : 'configured_unverified';
  const credentialsReady =
    context.credentials?.storageReady === true &&
    context.credentials?.encryptionConfigured === true;
  const credentialsStatus: CapabilityStatus = credentialsReady ? 'operational' : 'unavailable';
  const credentialProviderStatus: CapabilityStatus =
    (context.credentials?.verifiedProviders ?? 0) > 0
      ? 'operational'
      : (context.credentials?.configuredProviders ?? 0) > 0
        ? 'configured_unverified'
        : 'unavailable';
  const emailReady = context.email?.storageReady === true;
  const emailOauthReady =
    emailReady &&
    context.email?.oauthConfigured === true &&
    context.email?.encryptionConfigured === true;
  const emailAccountStatus: CapabilityStatus = emailOauthReady
    ? 'operational'
    : emailReady
      ? 'configured_unverified'
      : 'unavailable';
  const emailScanStatus: CapabilityStatus =
    emailOauthReady &&
    context.email?.jobsReady === true &&
    (context.email?.connectedAccounts ?? 0) > 0
      ? 'operational'
      : emailOauthReady && context.email?.jobsReady === true
        ? 'configured_unverified'
        : 'unavailable';
  const emailDiscoveryStatus: CapabilityStatus =
    (context.email?.discoveryCount ?? 0) > 0
      ? 'operational'
      : emailScanStatus === 'operational'
        ? 'configured_unverified'
        : 'unavailable';
  const businessReady = context.business?.storageReady === true;
  const operationsReady = context.operations?.storageReady === true;
  const executionReady = context.execution?.storageReady === true;
  const growthReady = context.growth?.storageReady === true;
  const executionOperational = executionReady && context.execution?.workerState === 'running';
  const businessResearchStatus: CapabilityStatus =
    businessReady && context.business?.researchAvailable === true
      ? 'operational'
      : businessReady
        ? 'configured_unverified'
        : 'unavailable';
  const gameBuildStatus: CapabilityStatus =
    context.game?.storageReady && context.game.bundleReady ? 'operational' : 'unavailable';
  const threeAssistantStatus: CapabilityStatus = !context.three?.storageReady
    ? 'unavailable'
    : context.three.providerUsable
      ? 'operational'
      : 'configured_unverified';
  const semanticState = context.knowledge?.semanticState ?? 'unconfigured';
  const semanticStatus: CapabilityStatus = semanticOperational
    ? 'operational'
    : semanticState === 'configured_unverified'
      ? 'configured_unverified'
      : semanticState === 'degraded'
        ? 'configured_unverified'
        : 'unavailable';

  const records: CapabilityRecord[] = [
    {
      id: 'intelligence.reasoning',
      name: 'Bounded intelligence reasoning',
      description:
        'The verified Gemini adapter can reason over a bounded request and return text. It cannot execute external actions.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: ['tests/unit/gemini-provider.test.ts', 'tests/unit/chat-service.test.ts'],
      permission: 'member',
      module: 'intelligence',
      inputSchema: 'Bounded prompt plus optional context and system instruction',
      outputSchema: 'Text response with provider and model provenance',
      risk: 'low',
      executionSupport: 'none',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.understand_request',
      name: 'Request understanding',
      description:
        'Classifies a request, identifies outcomes, constraints, risks, missing information and approval needs.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/request-understanding.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner request text and optional conversation context',
      outputSchema: 'RequestUnderstanding',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.retrieve_context',
      name: 'Planning context retrieval',
      description:
        'Retrieves bounded conversation, approved memory and indexed document context with provenance.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Memory or document storage'],
      evidence: ['tests/unit/planning-service.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id, request and conversation id',
      outputSchema: 'PlanningContextSummary and labelled context text',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.decompose',
      name: 'AI-assisted task decomposition',
      description:
        'Asks the verified Gemini adapter for a strict structured plan, then validates it locally.',
      status: provider,
      runnable: providerRunnable && context.storageReady,
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Writable planning store'],
      evidence: ['tests/unit/planning-service.test.ts', 'tests/unit/plan-validation.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'RequestUnderstanding, bounded context and capability catalogue',
      outputSchema: 'GeneratedPlan validated against a strict schema',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.validate',
      name: 'Plan validation',
      description:
        'Rejects malformed plans, unknown capabilities, invalid dependencies and task-limit violations.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/plan-validation.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'GeneratedPlan and capability catalogue',
      outputSchema: 'Validated plan or validation error',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.select_capabilities',
      name: 'Capability selection',
      description:
        'Checks every requested capability against the live registry and records unavailable blockers.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Capability registry'],
      evidence: ['tests/unit/planning-service.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Capability identifiers from a validated plan',
      outputSchema: 'Availability, runnable and execution-support decisions',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.create_plan',
      name: 'Durable plan creation',
      description: 'Persists an owner-scoped plan, tasks, dependencies, approvals and events.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: providerRunnable && context.storageReady,
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Writable planning store'],
      evidence: ['tests/unit/planning-repository.test.ts', 'tests/unit/planning-service.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Validated plan and request context',
      outputSchema: 'PlanDetail',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.review_plan',
      name: 'Plan review',
      description: 'Reads a plan with tasks, dependencies, approvals and progress for the owner.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/planning-repository.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id and plan id',
      outputSchema: 'PlanDetail',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.approve_plan',
      name: 'Plan approval',
      description:
        'Approves a specific plan payload after validating owner, payload and approval state.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Pending plan approval'],
      evidence: ['tests/unit/planning-repository.test.ts', 'tests/unit/execution-boundary.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id, plan id and approval id',
      outputSchema: 'Updated plan and audit event',
      risk: 'high',
      executionSupport: 'internal',
      approvalPolicy: 'plan',
    },
    {
      id: 'planning.reject_plan',
      name: 'Plan rejection',
      description:
        'Rejects a plan, invalidates its approvals and cancels tasks that have not started.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Pending plan approval'],
      evidence: ['tests/unit/planning-service.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id, plan id and optional reason',
      outputSchema: 'Rejected plan and audit event',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.edit_plan',
      name: 'Plan task editing',
      description: 'Edits or removes optional tasks and invalidates stale approvals.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Editable plan'],
      evidence: ['tests/unit/planning-service.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id, plan id, task id and changes',
      outputSchema: 'Updated plan',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'planning.decide_task_approval',
      name: 'Task action approval',
      description:
        'Approves or rejects one consequential task action against its exact payload hash.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Pending task approval'],
      evidence: ['tests/unit/planning-service.test.ts', 'tests/unit/execution-boundary.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id, plan id, approval id and decision',
      outputSchema: 'Updated task and approval state',
      risk: 'high',
      executionSupport: 'internal',
      approvalPolicy: 'task',
    },
    {
      id: 'planning.cancel_plan',
      name: 'Plan cancellation',
      description: 'Cancels a non-terminal plan and invalidates pending approvals.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Owner-scoped plan'],
      evidence: ['tests/unit/planning-repository.test.ts'],
      permission: 'member',
      module: 'planning',
      inputSchema: 'Owner id and plan id',
      outputSchema: 'Cancelled plan and audit event',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'tasks.get_status',
      name: 'Task status',
      description: 'Returns the current task and plan state without claiming execution.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/planning-repository.test.ts'],
      permission: 'member',
      module: 'tasks',
      inputSchema: 'Owner id, plan id and optional task id',
      outputSchema: 'PlanStatus and TaskStatus',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'tasks.list',
      name: 'Task listing',
      description: 'Lists owner-scoped tasks and plans with blockers and approvals.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/planning-repository.test.ts'],
      permission: 'member',
      module: 'tasks',
      inputSchema: 'Owner id and optional filters',
      outputSchema: 'PlanListResult',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'tasks.get_result',
      name: 'Task result',
      description: 'Reads a persisted task result only when an adapter actually recorded one.',
      status: planningStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable planning store'],
      evidence: ['tests/unit/execution-boundary.test.ts'],
      permission: 'member',
      module: 'tasks',
      inputSchema: 'Owner id, plan id and task id',
      outputSchema: 'Task result or an explicit not-run state',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },

    {
      id: 'development.workspace.create',
      name: 'Development workspace creation',
      description: 'Creates an owner-scoped, path-contained workspace for generated projects.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Writable workspace root', 'Owner-scoped development storage'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ name, description?, projectType }',
      outputSchema: 'WorkspaceRecord',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.workspace.inspect',
      name: 'Development workspace inspection',
      description: 'Reads a workspace manifest, files, processes and artifacts for its owner.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped development storage'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName }',
      outputSchema: 'WorkspaceDetail',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.workspace.close',
      name: 'Development workspace closure',
      description: 'Closes a workspace without deleting its files or claiming destructive cleanup.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped development storage'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'WorkspaceRecord',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.file.create',
      name: 'Workspace file creation',
      description: 'Creates a UTF-8 text file with containment, size limits, hash and revision.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Active owner workspace'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, path, content }',
      outputSchema: 'FileRecord with verification',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.file.read',
      name: 'Workspace file read',
      description: 'Reads a tracked workspace text file and reports hash consistency.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped workspace'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, path }',
      outputSchema: 'FileReadResult',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.file.edit',
      name: 'Workspace file editing',
      description:
        'Edits an existing workspace file and records the previous content as a revision.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Active owner workspace'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, path, oldText, newText }',
      outputSchema: 'FileRecord with verification',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.file.list',
      name: 'Workspace file listing',
      description: 'Lists the tracked file manifest for an owner workspace.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped workspace'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName }',
      outputSchema: 'FileRecord[]',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.file.revisions',
      name: 'Workspace file revisions',
      description: 'Lists recoverable revisions for a workspace file.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped workspace'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, path }',
      outputSchema: 'FileRevision[]',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.command.run',
      name: 'Isolated development command',
      description:
        'Runs one allowlisted command in Docker with no network, a read-only root and workspace-only storage.',
      status: developmentCommandStatus,
      runnable: developmentCommands,
      provider: 'docker',
      requirements: ['Docker daemon', 'Configured Node image', 'Active owner workspace'],
      evidence: [
        'tests/unit/development-service.test.ts',
        'tests/unit/development-docker.integration.test.ts',
        'tests/unit/development-adapters.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, commandId }',
      outputSchema: 'ProcessRecord with bounded output',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.process.inspect',
      name: 'Development process inspection',
      description: 'Reads persisted process state, exit code and bounded output.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped process record'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ processId }',
      outputSchema: 'ProcessRecord',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.process.cancel',
      name: 'Development process cancellation',
      description: 'Cancels a running isolated process and preserves partial output.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Running owner process'],
      evidence: ['tests/unit/development-service.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ processId }',
      outputSchema: 'ProcessRecord',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.artifact.inspect',
      name: 'Development artifact inspection',
      description: 'Verifies artifact metadata and file integrity for its owner.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped artifact'],
      evidence: ['tests/unit/development-artifacts.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ artifactId }',
      outputSchema: 'ArtifactRecord with integrity',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.preview.build',
      name: 'Isolated preview build',
      description:
        'Runs an approved project build in the isolated Docker command runner and registers the verified output.',
      status: previewStatus,
      runnable: previewReady && developmentCommands,
      provider: 'docker',
      requirements: ['Ready Docker command runner', 'Workspace package build script'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName }',
      outputSchema: 'Build process, output directory and artifact',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.preview.create',
      name: 'Isolated project preview',
      description:
        'Starts a temporary private preview for supported static HTML or verified static build output. No public publishing.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'docker',
      requirements: ['Ready isolated preview provider', 'Static index.html in workspace output'],
      evidence: ['tests/unit/preview-docker.integration.test.ts', 'tests/e2e/preview.spec.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId | workspaceName, outputDir?, expiresMinutes? }',
      outputSchema: 'Preview record with lifecycle and health state',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.preview.inspect',
      name: 'Preview inspection',
      description:
        'Reads owner-scoped preview lifecycle, health history and verification metadata.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'internal',
      requirements: ['Owner-scoped preview record'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Preview detail',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.preview.start',
      name: 'Preview start',
      description: 'Starts a stopped preview through a fresh isolated runtime.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'docker',
      requirements: ['Ready isolated preview provider'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'New preview runtime',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.preview.stop',
      name: 'Preview stop',
      description: 'Stops the preview runtime and revokes its access tokens.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'internal',
      requirements: ['Active preview runtime'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Preview record',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.preview.health',
      name: 'Preview health check',
      description: 'Checks the actual preview HTTP response over its private Unix socket.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'internal',
      requirements: ['Running preview runtime'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Health result with HTTP status and latency',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.preview.verify',
      name: 'Browser verification',
      description:
        'Opens the preview in a restricted browser, checks five viewports, captures screenshots and reports errors.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'internal',
      requirements: ['Ready preview provider', 'Playwright Chromium runtime'],
      evidence: ['tests/e2e/preview.spec.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Verification report with screenshot evidence',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.preview.logs',
      name: 'Preview logs',
      description: 'Returns bounded logs from the isolated preview runtime.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'docker',
      requirements: ['Running preview runtime'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Bounded log text',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'development.preview.cleanup',
      name: 'Preview cleanup',
      description: 'Stops the runtime, revokes access and preserves the audit record.',
      status: previewStatus,
      runnable: previewReady,
      provider: 'internal',
      requirements: ['Owner-scoped preview record'],
      evidence: ['tests/unit/preview-docker.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ previewId }',
      outputSchema: 'Cleaned preview record',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'development.framework.detect',
      name: 'Framework detection',
      description:
        'Reads package manifests and project files, selects only registry-supported frameworks and reports conflicts without executing project code.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Readable development workspace'],
      evidence: ['tests/unit/development-frameworks.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'ProjectInspection',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.framework.inspect',
      name: 'Framework project inspection',
      description:
        'Reports package manager, scripts, lockfiles, entry points, environment variable names, database dependencies and known limitations.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Readable development workspace'],
      evidence: ['tests/unit/development-frameworks.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'ProjectInspection',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.project.scaffold',
      name: 'Approved project scaffolding',
      description:
        'Creates a supported template through the existing file revision and audit system in an empty workspace.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Empty writable development workspace', 'Supported template'],
      evidence: ['tests/unit/development-scaffolding.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, templateId }',
      outputSchema: 'Scaffold result with created paths',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.dependency.plan',
      name: 'Dependency installation plan',
      description:
        'Builds an explicit plan with registry, lockfiles, lifecycle-script findings and an honest blocked/ready state.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Readable package manifest'],
      evidence: ['tests/unit/development-dependencies.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'Dependency install plan',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.dependency.install',
      name: 'Workspace dependency installation',
      description:
        'Approval-gated npm installation inside a resource-limited Docker container with lifecycle scripts disabled and an allowlisted registry.',
      status: dependencyStatus,
      runnable: dependencyReady,
      provider: 'docker',
      requirements: [
        'Explicit A_E_DEPENDENCY_NETWORK=host',
        'Allowlisted registry',
        'Docker image',
        'Explicit owner confirmation',
      ],
      evidence: [
        'tests/unit/development-dependencies.test.ts',
        'tests/unit/development-framework-smoke.integration.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, confirm: true, planId? }',
      outputSchema: 'Dependency install record with lockfile hash',
      risk: 'high',
      executionSupport: 'internal',
      approvalPolicy: 'task',
    },
    {
      id: 'development.service.create',
      name: 'Development service creation',
      description:
        'Creates an owner- and workspace-scoped service from an approved framework start command.',
      status: serviceStatus,
      runnable: serviceReady,
      provider: 'docker',
      requirements: ['Supported backend framework', 'Docker service runtime'],
      evidence: [
        'tests/unit/development-projects.test.ts',
        'tests/unit/development-service.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, name, frameworkId, projectPath? }',
      outputSchema: 'ServiceRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.service.start',
      name: 'Development service start',
      description:
        'Starts a service on a private Unix socket with no network, read-only root and resource limits.',
      status: serviceStatus,
      runnable: serviceReady,
      provider: 'docker',
      requirements: ['Docker service runtime', 'Built service output'],
      evidence: [
        'tests/unit/development-projects.test.ts',
        'tests/unit/development-service.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ serviceId }',
      outputSchema: 'ServiceRecord with health evidence',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.service.inspect',
      name: 'Development service inspection',
      description:
        'Reports actual container state, health checks, socket path and logs without exposing credentials.',
      status: serviceStatus,
      runnable: serviceReady,
      provider: 'docker',
      requirements: ['Owner-scoped service record'],
      evidence: [
        'tests/unit/development-projects.test.ts',
        'tests/unit/development-service.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ serviceId }',
      outputSchema: 'Service inspection',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.service.stop',
      name: 'Development service stop',
      description: 'Stops the container, records the state and leaves no public port.',
      status: serviceStatus,
      runnable: serviceReady,
      provider: 'docker',
      requirements: ['Owner-scoped service record'],
      evidence: [
        'tests/unit/development-projects.test.ts',
        'tests/unit/development-service.test.ts',
      ],
      permission: 'member',
      module: 'development',
      inputSchema: '{ serviceId }',
      outputSchema: 'Stopped ServiceRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.database.create',
      name: 'Isolated workspace database',
      description:
        'Creates a workspace-scoped SQLite file with no public port; PostgreSQL remains an explicit unavailable contract.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Writable workspace'],
      evidence: ['tests/unit/development-projects.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, engine }',
      outputSchema: 'WorkspaceDatabaseRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.database.inspect',
      name: 'Workspace database inspection',
      description:
        'Reports engine, state and relative path without exposing credentials to browser clients.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Owner-scoped database record'],
      evidence: ['tests/unit/development-projects.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'WorkspaceDatabaseRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.database.migrate',
      name: 'Project database migration',
      description:
        'Contract for project-specific migrations. No project migration runner is enabled; this capability is not runnable.',
      status: 'unavailable',
      runnable: false,
      provider: 'none',
      requirements: ['Approved project migration runner (not implemented)'],
      evidence: ['tests/unit/development-projects.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, databaseId, migration }',
      outputSchema: 'Blocked result',
      risk: 'high',
      executionSupport: 'none',
      approvalPolicy: 'task',
    },
    {
      id: 'development.project.build',
      name: 'Framework project build',
      description:
        'Runs the framework-approved build command inside the existing no-network Docker runner.',
      status: developmentCommandStatus,
      runnable: developmentCommands,
      provider: 'docker',
      requirements: ['Dependency installation completed', 'Approved build script'],
      evidence: ['tests/unit/development-framework-smoke.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'ProcessRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.project.test',
      name: 'Project test execution',
      description:
        'Runs the approved test script and records real counts parsed from the command output.',
      status: developmentCommandStatus,
      runnable: developmentCommands,
      provider: 'docker',
      requirements: ['Approved test script', 'Dependency installation completed'],
      evidence: ['tests/unit/development-framework-smoke.integration.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId }',
      outputSchema: 'ProcessRecord and TestRunRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.project.debug',
      name: 'Evidence-driven debugging',
      description:
        'Normalises captured process, service and browser evidence, classifies errors and optionally asks Gemini for an unverified explanation.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'gemini',
      requirements: [
        'Captured failure evidence',
        'Optional verified Gemini connection for analysis',
      ],
      evidence: ['tests/unit/development-debugging.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, processId?, serviceId?, analyze? }',
      outputSchema: 'DebugReportRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.project.repair',
      name: 'Approval-gated project repair',
      description:
        'Applies a supplied file correction only through an approved planning task, preserving revisions before rebuild and retest.',
      status: developmentStatus,
      runnable: developmentStorage,
      provider: 'internal',
      requirements: ['Approved task payload', 'Writable workspace', 'Existing revision history'],
      evidence: ['tests/unit/development-adapters.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: '{ workspaceId, path, content, expectedHash }',
      outputSchema: 'Repair result with revision and verification evidence',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'memory.create',
      name: 'Personal memory creation',
      description:
        'Owner-approved memories are stored with typed category detail, title, provenance and audit history.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/memory-extraction.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.retrieve',
      name: 'Relevant memory retrieval',
      description: 'Approved, unexpired memories are ranked and bounded before Gemini requests.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.update',
      name: 'Memory correction and supersession',
      description: 'Corrections keep revision history; superseded decisions remain recorded.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.delete',
      name: 'Memory deletion',
      description: 'Owner deletion is soft, audited and removes the record from retrieval.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/e2e/memory.spec.ts'],
      permission: 'member',
    },
    {
      id: 'memory.search',
      name: 'Memory search',
      description: 'Keyword and recency ranking across owner-scoped memory categories.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.project_context',
      name: 'Project memory context',
      description:
        'Project decisions and constraints are retained separately from conversation history.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.provenance',
      name: 'Memory provenance',
      description: 'Source references, revisions and audit records accompany retained memories.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.projects',
      name: 'Structured project memory',
      description:
        'Project status, decisions, architecture and constraints are retained with verification state and supersession history.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/knowledge-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.retention',
      name: 'Memory retention and archival',
      description:
        'Temporary memories expire, archived records leave retrieval, and permanent project decisions remain durable.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'knowledge.search',
      name: 'Unified knowledge search',
      description:
        'Owner-scoped hybrid retrieval across approved memory, projects, indexed documents, conversations and research. Exact, keyword and conceptual signals are ranked deterministically; semantic similarity is added only when verified embeddings are available.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable memory and document stores'],
      evidence: ['tests/unit/knowledge-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'knowledge.conflicts',
      name: 'Knowledge conflict reporting',
      description:
        'Competing memory values are surfaced with their sources instead of being silently resolved.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/knowledge-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'knowledge.embeddings',
      name: 'Semantic embeddings',
      description:
        'Gemini gemini-embedding-001 embeddings are implemented behind an explicit verification gate. Without a verified key, semantic retrieval is unavailable and A E does not label lexical matching as semantic.',
      status: semanticStatus,
      runnable: semanticOperational,
      provider: 'gemini',
      requirements: ['GEMINI_API_KEY', 'Explicit embedding verification'],
      evidence: [
        'tests/unit/knowledge-intelligence.test.ts',
        'tests/unit/knowledge-service-intelligence.test.ts',
      ],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.hybrid_search',
      name: 'Hybrid knowledge ranking',
      description:
        'Combines exact phrase, keyword, conceptual expansion, project, entity, importance, reliability and recency signals with deduplication and temporal filtering.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable knowledge stores'],
      evidence: [
        'tests/unit/knowledge-service-intelligence.test.ts',
        'tests/unit/knowledge-intelligence.test.ts',
      ],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.contextual_retrieval',
      name: 'Contextual retrieval',
      description:
        'Assembles a bounded, deduplicated context bundle with provenance, relevance labels, conflicts and missing-context notices.',
      status: knowledgeReady ? 'operational' : 'unavailable',
      runnable: knowledgeReady,
      provider: 'internal',
      requirements: ['Owner-scoped knowledge stores'],
      evidence: [
        'tests/unit/knowledge-intelligence.test.ts',
        'tests/unit/knowledge-service-intelligence.test.ts',
      ],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.relationships',
      name: 'Knowledge relationships',
      description:
        'Stores typed, owner-scoped relationships with provenance and an explicit inferred or confirmed verification state.',
      status: knowledgeGraphReady ? 'operational' : 'unavailable',
      runnable: knowledgeGraphReady,
      provider: 'internal',
      requirements: ['Knowledge schema v13'],
      evidence: ['tests/unit/knowledge-intelligence.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.entity_resolution',
      name: 'Deterministic entity resolution',
      description:
        'Resolves exact normalised names and owner-confirmed aliases. Similar but non-identical names remain separate.',
      status: knowledgeGraphReady ? 'operational' : 'unavailable',
      runnable: knowledgeGraphReady,
      provider: 'internal',
      requirements: ['Knowledge schema v13'],
      evidence: ['tests/unit/knowledge-intelligence.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.temporal_reasoning',
      name: 'Temporal knowledge reasoning',
      description:
        'Labels current, historical, superseded, expired, planned and confirmed records without deleting history.',
      status: knowledgeReady ? 'operational' : 'unavailable',
      runnable: knowledgeReady,
      provider: 'internal',
      requirements: ['Owner-scoped records with timestamps'],
      evidence: ['tests/unit/knowledge-intelligence.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.conflict_detection',
      name: 'Cross-source conflict detection',
      description:
        'Surfaces competing values, direct contradictions, different reporting periods and updated information while preserving both records.',
      status: knowledgeReady ? 'operational' : 'unavailable',
      runnable: knowledgeReady,
      provider: 'internal',
      requirements: ['Owner-scoped knowledge records'],
      evidence: ['tests/unit/knowledge-intelligence.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.freshness_assessment',
      name: 'Knowledge freshness assessment',
      description:
        'Derives freshness from recorded timestamps and verification state. It never invents a date or refreshes Drive automatically.',
      status: knowledgeReady ? 'operational' : 'unavailable',
      runnable: knowledgeReady,
      provider: 'internal',
      requirements: ['Recorded timestamps'],
      evidence: ['tests/unit/knowledge-intelligence.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.document_chunking',
      name: 'Heading-aware document chunking',
      description:
        'Chunks text at heading, paragraph and line boundaries and preserves section paths and character offsets.',
      status: documentsReady ? 'operational' : 'unavailable',
      runnable: documentsReady,
      provider: 'internal',
      requirements: ['Document index'],
      evidence: ['tests/unit/documents.test.ts'],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'knowledge.context_assembly',
      name: 'Knowledge context assembly',
      description:
        'Builds provider-ready context within record, character and per-category budgets and records bounded retrieval metadata.',
      status: knowledgeReady ? 'operational' : 'unavailable',
      runnable: knowledgeReady,
      provider: 'internal',
      requirements: ['Owner-scoped knowledge stores'],
      evidence: [
        'tests/unit/knowledge-intelligence.test.ts',
        'tests/unit/knowledge-service-intelligence.test.ts',
      ],
      permission: 'member',
      module: 'knowledge',
    },
    {
      id: 'research.plan',
      name: 'Research planning',
      description:
        'Classifies an objective, detects scope and freshness, and decomposes it into bounded questions with source expectations.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-planning.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ objective, scope? }',
      outputSchema: 'ResearchPlan',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.knowledge.search',
      name: 'Internal knowledge research',
      description:
        'Searches approved memory, project context, indexed documents, Drive text and earlier conversations with provenance.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable memory and document stores'],
      evidence: ['tests/unit/research-service.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchSource[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.web.search',
      name: 'External web search',
      description:
        'Searches the web through an explicitly configured search provider. No provider is configured by default and there is no silent substitution.',
      status: researchSearchStatus,
      runnable: researchSearchAvailable,
      provider: 'none',
      requirements: [
        'A_E_SEARCH_PROVIDER',
        'TAVILY_API_KEY',
        'Successful bounded provider verification',
      ],
      evidence: ['tests/unit/research-provider.test.ts', 'tests/unit/research-service.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ query, maxResults }',
      outputSchema: 'SearchResultItem[]',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'research.source.retrieve',
      name: 'Safe source retrieval',
      description:
        'Retrieves readable HTTP(S) pages with private-network blocking, redirect revalidation, bounded size and no script execution.',
      status: researchSearchStatus,
      runnable: researchSearchAvailable,
      provider: 'internal',
      requirements: ['Configured and verified external search provider'],
      evidence: ['tests/unit/research-fetch.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ url }',
      outputSchema: 'FetchedPage',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.source.assess',
      name: 'Source assessment',
      description:
        'Classifies publisher type, primary/secondary status, reliability and staleness with a documented rationale. It does not claim absolute truth.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-source.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ sourceId }',
      outputSchema: 'ResearchSourceAssessment',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.evidence.extract',
      name: 'Evidence extraction',
      description:
        'Extracts short exact excerpts with source provenance and never generates quotations or statistics.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Retrieved source text'],
      evidence: ['tests/unit/research-source.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ sourceId, query }',
      outputSchema: 'ResearchEvidenceRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.evidence.compare',
      name: 'Cross-source comparison',
      description:
        'Compares evidence for corroboration and possible conflicts while preserving both sides of a disagreement.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Evidence records from at least two independent sources'],
      evidence: ['tests/unit/research-source.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchFindingRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.citation.generate',
      name: 'Grounded citations',
      description:
        'Builds claim-to-source citations from retrieved evidence and rejects report citations that do not map to a source.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Evidence and source records'],
      evidence: ['tests/unit/research-report.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchCitationRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.report.generate',
      name: 'Research report generation',
      description:
        'Generates a deterministic cited report with findings, conflicts, limitations and an evidence appendix.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-report.test.ts', 'tests/unit/research-service.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchReportRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.report.export',
      name: 'Research report export',
      description:
        'Exports the latest report as Markdown with citations preserved. PDF and DOCX are not implemented.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Generated research report'],
      evidence: ['tests/unit/research-report.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId, format: markdown }',
      outputSchema: 'text/markdown',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.refresh',
      name: 'Research refresh',
      description:
        'Creates a linked continuation run so earlier reports and citations remain unchanged.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-service.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchDetail',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.continue',
      name: 'Research continuation',
      description:
        'Creates a child investigation that reuses the prior questions and searches previous reports as internal evidence.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-service.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchDetail',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.plan',
      name: 'Multi-stage investigation planning',
      description:
        'Builds dependent stages from the actual research questions, including landscape, detailed investigation, verification, comparison and synthesis.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchStageRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.execute',
      name: 'Bounded multi-stage investigation',
      description:
        'Executes dependent stages with an investigation-wide budget. External stages remain unavailable unless a search provider is configured and verified.',
      status: researchSearchAvailable ? researchSearchStatus : researchStatus,
      runnable: researchReady && researchSearchAvailable,
      provider: researchSearchAvailable ? 'internal' : 'none',
      requirements: [
        'Writable research store',
        'Configured and verified external search for hybrid mode',
      ],
      evidence: ['tests/unit/research-investigation.test.ts', 'tests/e2e/research.spec.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchDetail',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.resume',
      name: 'Investigation pause and resume',
      description:
        'Pauses between bounded operations, persists stage state, and resumes without restarting completed work. Owner-triggered continuation remains available after a process restart.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Writable research store'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchDetail',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.gap_analysis',
      name: 'Evidence gap analysis',
      description:
        'Detects missing evidence, single-source support, conflicts, missing dates, stale material and missing official sources from recorded evidence only.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Recorded findings and evidence'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchGapRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.followup',
      name: 'Targeted follow-up research',
      description:
        'Creates follow-up questions linked to recorded gaps, preserves parent questions and runs them within the same investigation budget.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Open evidence gaps and remaining follow-up budget'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchQuestion[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.evidence.assess_independence',
      name: 'Source independence assessment',
      description:
        'Labels source pairs independent, repeated publication, shared origin or unknown. Different domains alone are not treated as independent corroboration.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Source records with canonical URLs and titles'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchSourceRelationRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.evidence.assess_confidence',
      name: 'Transparent confidence assessment',
      description:
        'Assigns understandable labels such as strongly supported, supported, tentative, conflicting, insufficient, outdated or unverified. No arbitrary percentages are produced.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['Evidence, independence and recency records'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchFindingAssessment',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.investigation.compare_versions',
      name: 'Research version comparison',
      description:
        'Compares report versions without rewriting history: new and removed sources, changed findings, resolved and new conflicts and newly stale findings.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['At least two preserved report versions'],
      evidence: ['tests/unit/research-investigation.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId, fromVersion, toVersion }',
      outputSchema: 'ResearchVersionComparison',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.web.discovery',
      name: 'Targeted public web discovery',
      description:
        'Classifies an objective into a discovery kind and sends topic, recency, domain and depth constraints to the configured search provider. External discovery is unavailable without a configured provider.',
      status: researchSearchAvailable ? researchSearchStatus : researchStatus,
      runnable: researchReady && researchSearchAvailable,
      provider: researchSearchAvailable ? 'internal' : 'none',
      requirements: ['Configured and verified external search provider'],
      evidence: ['tests/unit/research-discovery.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ objective, scope }',
      outputSchema: 'ResearchDiscoveryKind',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.report.synthesis',
      name: 'Grounded AI research synthesis',
      description:
        'Optionally asks the configured intelligence provider for an analytical summary of recorded evidence. Invalid citations are discarded and the provider is never silently substituted.',
      status: provider,
      runnable: researchReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Connected and verified Gemini provider', 'Recorded evidence with citations'],
      evidence: ['tests/unit/research-synthesis.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchSynthesisOutcome',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.report.export_text',
      name: 'Research report text export',
      description:
        'Exports the preserved report as plain text derived from the Markdown report. No new facts are generated during export.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['A preserved research report'],
      evidence: ['tests/unit/research-report.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId, format: txt }',
      outputSchema: 'ResearchExport',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.monitor.schedule',
      name: 'Recurring research monitoring',
      description:
        'Creates an owner-scoped monitor backed by the existing durable job scheduler. The monitor is paused, resumed or archived explicitly; a missing schedule is reported honestly.',
      status: context.jobs?.storageReady ? researchStatus : 'unavailable',
      runnable: researchReady && context.jobs?.storageReady === true,
      provider: 'internal',
      requirements: ['Writable research store', 'Writable job scheduler'],
      evidence: ['tests/unit/research-monitor.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ objective, schedule }',
      outputSchema: 'ResearchMonitor',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.monitor.run',
      name: 'Continuous market and topic discovery',
      description:
        'Runs a monitored investigation, compares retrieved sources with prior runs and records new, changed and unchanged sources with provenance. No new information is claimed for a failed or blocked run.',
      status: researchStatus,
      runnable: researchReady,
      provider: researchSearchAvailable ? 'internal' : 'none',
      requirements: ['Writable research store', 'External search for public web discovery'],
      evidence: ['tests/unit/research-monitor.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ monitorId }',
      outputSchema: 'ResearchMonitorRunResult',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'research.tasks.create',
      name: 'Research-to-task review bridge',
      description:
        'Converts evidence-backed findings into a validated planning record. Consequential tasks remain awaiting exact owner approval; research alone grants no execution permission.',
      status: researchStatus,
      runnable: researchReady,
      provider: 'internal',
      requirements: ['A preserved report with usable findings', 'Writable planning store'],
      evidence: ['tests/unit/research-tasks.test.ts'],
      permission: 'member',
      module: 'research',
      inputSchema: '{ researchId }',
      outputSchema: 'ResearchTaskConversion',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'task',
    },
    {
      id: 'attachments.cleanup',
      name: 'Attachment lifecycle cleanup',
      description:
        'Conversation deletion, audio retention and orphan sweeps remove owner-scoped attachment files and report failures honestly.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable attachment root and SQLite store'],
      evidence: ['tests/unit/attachment-cleanup.test.ts'],
      permission: 'member',
    },
    {
      id: 'account.owner',
      name: 'Owner account and sessions',
      description:
        'Owner profile, password enrollment, preferences, revocable sessions and account activity. First enrollment requires a one-time server bootstrap token.',
      status: context.storageReady ? 'operational' : 'unavailable',
      runnable: context.storageReady,
      provider: 'internal',
      requirements: [
        'A_E_OWNER_BOOTSTRAP_TOKEN for first enrollment',
        'SQLite owner profile and session store',
      ],
      evidence: ['tests/unit/owner-account.test.ts', 'tests/e2e/owner-account.spec.ts'],
      permission: 'member',
      module: 'account',
      inputSchema: '{ token, password, username?, email?, displayName? }',
      outputSchema: 'OwnerProfile without password material',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'google.ecosystem_hub',
      name: 'Unified Google ecosystem hub',
      description:
        'One OAuth application, per-service consent, encrypted token storage, operational Drive/Docs/Sheets/Slides/Forms adapters and honest service status.',
      status:
        workspaceReady.size > 0
          ? 'operational'
          : googleConfigured
            ? 'configured_unverified'
            : 'unavailable',
      runnable: googleConfigured,
      provider: 'internal',
      requirements: ['Google OAuth client credentials', 'A_E_TOKEN_ENCRYPTION_KEY'],
      evidence: ['tests/unit/google-integrations.test.ts', 'tests/e2e/owner-account.spec.ts'],
      permission: 'member',
      module: 'google',
      inputSchema: '{ serviceId } or OAuth application credentials',
      outputSchema: 'GoogleIntegrationStatus with per-service state',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },

    {
      id: 'google.drive.search',
      name: 'Google Drive search',
      description:
        'Searches owner-authorised Drive files by name, MIME type, folder, full text or supported Drive query syntax.',
      status: workspaceReady.has('google-drive')
        ? workspaceVerified.has('google-drive')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-drive'),
      provider: 'google',
      requirements: ['Connected Google Drive with the Drive scope'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'DriveSearchInput with bounded page size',
      outputSchema: 'DriveSearchResult with real file metadata and nextPageToken',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'google.drive.upload',
      name: 'Google Drive upload',
      description:
        'Uploads a bounded owner-approved file with MIME validation and idempotency protection.',
      status: workspaceReady.has('google-drive')
        ? workspaceVerified.has('google-drive')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-drive'),
      provider: 'google',
      requirements: ['Drive write scope', 'Owner approval for the exact upload payload'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Name, MIME type, bytes and optional parent folder',
      outputSchema: 'Created Drive file metadata',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.drive.organise',
      name: 'Google Drive organisation',
      description:
        'Creates folders, renames, moves, shares, trashes or restores owner-authorised Drive files.',
      status: workspaceReady.has('google-drive')
        ? workspaceVerified.has('google-drive')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-drive'),
      provider: 'google',
      requirements: ['Drive write scope', 'Owner approval for moves, sharing and deletion'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Drive organisation action and file identifiers',
      outputSchema: 'Provider-confirmed file metadata or permission identifier',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.docs.create',
      name: 'Google Docs creation',
      description:
        'Creates a private Google Doc, writes supported body text and verifies the returned document.',
      status: workspaceReady.has('google-docs')
        ? workspaceVerified.has('google-docs')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-docs'),
      provider: 'google',
      requirements: ['Google Docs write scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Title, optional body and optional parent folder',
      outputSchema: 'GoogleDoc with real documentId, URL and revision',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.docs.update',
      name: 'Google Docs update',
      description: 'Appends, replaces, formats, lists or adds tables to an existing Google Doc.',
      status: workspaceReady.has('google-docs')
        ? workspaceVerified.has('google-docs')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-docs'),
      provider: 'google',
      requirements: ['Google Docs write scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Document id plus up to 50 supported update requests',
      outputSchema: 'Updated GoogleDoc with provider-confirmed content',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.docs.read',
      name: 'Google Docs read',
      description: 'Reads a Google Doc title, text and revision after owner authorisation.',
      status: workspaceReady.has('google-docs')
        ? workspaceVerified.has('google-docs')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-docs'),
      provider: 'google',
      requirements: ['Google Docs scope'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Document identifier',
      outputSchema: 'GoogleDoc',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'google.sheets.read',
      name: 'Google Sheets read',
      description:
        'Reads spreadsheet metadata, values, formulas and a bounded deterministic analysis.',
      status: workspaceReady.has('google-sheets')
        ? workspaceVerified.has('google-sheets')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-sheets'),
      provider: 'google',
      requirements: ['Google Sheets scope'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Spreadsheet id, range and analysis flag',
      outputSchema: 'Sheet metadata, values, formulas and analysis',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'google.sheets.update',
      name: 'Google Sheets update',
      description:
        'Creates spreadsheets and writes, appends, formats or sorts bounded ranges with approval.',
      status: workspaceReady.has('google-sheets')
        ? workspaceVerified.has('google-sheets')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-sheets'),
      provider: 'google',
      requirements: ['Google Sheets write scope', 'Owner approval for cell modifications'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Spreadsheet action, range and bounded values',
      outputSchema: 'Provider-confirmed updated range and cells',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.slides.create',
      name: 'Google Slides creation',
      description:
        'Creates a presentation from a structured outline and verifies the real slide count.',
      status: workspaceReady.has('google-slides')
        ? workspaceVerified.has('google-slides')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-slides'),
      provider: 'google',
      requirements: ['Google Slides write scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Title, optional subtitle and bounded slide outline',
      outputSchema: 'PresentationInfo with real presentationId, URL and slide count',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.slides.update',
      name: 'Google Slides update',
      description: 'Adds, edits or reorders slides using owner-approved provider requests.',
      status: workspaceReady.has('google-slides')
        ? workspaceVerified.has('google-slides')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-slides'),
      provider: 'google',
      requirements: ['Google Slides write scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Presentation id and bounded update requests',
      outputSchema: 'Updated presentation record and verified provider state',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.forms.create',
      name: 'Google Forms creation',
      description:
        'Creates a form with supported question types and verifies the provider structure.',
      status: workspaceReady.has('google-forms')
        ? workspaceVerified.has('google-forms')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-forms'),
      provider: 'google',
      requirements: ['Google Forms body scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Title, description and bounded supported questions',
      outputSchema: 'FormInfo with real formId and responderUri',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.forms.update',
      name: 'Google Forms update',
      description: 'Updates form title, description, questions or removes items with approval.',
      status: workspaceReady.has('google-forms')
        ? workspaceVerified.has('google-forms')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-forms'),
      provider: 'google',
      requirements: ['Google Forms body write scope', 'Owner approval'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Form id, info and bounded question changes',
      outputSchema: 'Updated form structure and verified item count',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'google.forms.responses',
      name: 'Google Forms responses',
      description:
        'Retrieves or summarises authorised form responses without exposing respondent identity.',
      status: workspaceReady.has('google-forms')
        ? workspaceVerified.has('google-forms')
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: workspaceReady.has('google-forms'),
      provider: 'google',
      requirements: ['Google Forms responses read scope'],
      evidence: ['tests/unit/google-workspace-adapters.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Form id and bounded page size',
      outputSchema: 'FormResponses or FormSummary without respondent email',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'google.workspace.verify',
      name: 'Google Workspace verification',
      description:
        'Verifies each connected Workspace API with a real bounded provider call and records the evidence.',
      status: workspaceReady.size > 0 ? 'operational' : 'unavailable',
      runnable: workspaceReady.size > 0,
      provider: 'google',
      requirements: ['Connected Google Workspace services'],
      evidence: ['tests/unit/google-workspace-service.test.ts'],
      permission: 'member',
      module: 'google-workspace',
      inputSchema: 'Optional service identifier',
      outputSchema: 'Verification result with honest provider detail',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'drive.oauth',
      name: 'Google Drive OAuth foundation',
      description: 'Least-privilege OAuth start, callback, encrypted token storage and revocation.',
      status: driveConfigured ? 'configured_unverified' : 'unavailable',
      runnable: driveConfigured,
      provider: 'internal',
      requirements: [
        'GOOGLE_OAUTH_CLIENT_ID',
        'GOOGLE_OAUTH_CLIENT_SECRET',
        'A_E_TOKEN_ENCRYPTION_KEY',
      ],
      evidence: ['tests/unit/drive-oauth.test.ts'],
      permission: 'member',
    },
    {
      id: 'drive.file_metadata',
      name: 'Google Drive file metadata',
      description:
        'Metadata is read only after a verified owner connection; no tokens reach the browser.',
      status: driveConnected
        ? 'operational'
        : driveConfigured
          ? 'configured_unverified'
          : 'unavailable',
      runnable: driveConnected,
      provider: 'internal',
      requirements: ['Verified Google Drive connection'],
      evidence: ['tests/unit/drive-oauth.test.ts'],
      permission: 'member',
    },
    {
      id: 'documents.local_index',
      name: 'Local document index',
      description:
        'Owner-uploaded UTF-8 text is chunked and searched locally; unsupported formats stay metadata-only.',
      status: documentsReady ? 'operational' : 'unavailable',
      runnable: documentsReady,
      provider: 'internal',
      requirements: ['Writable SQLite document store'],
      evidence: ['tests/unit/documents.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'drive.document_indexing',
      name: 'Drive content indexing',
      description:
        'An owner-selected UTF-8 text file can be downloaded and indexed after Drive is verified. Other formats remain metadata-only.',
      status: driveConnected
        ? 'operational'
        : driveConfigured
          ? 'configured_unverified'
          : 'unavailable',
      runnable: driveConnected,
      provider: 'internal',
      requirements: ['Verified Google Drive connection', 'Owner-selected file identifier'],
      evidence: ['tests/unit/drive-oauth.test.ts', 'tests/unit/knowledge-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'gemini_verification',
      name: 'Gemini connection verification',
      description: 'A bounded live request proves the configured key and model.',
      status: context.provider.state === 'unconfigured' ? 'unavailable' : 'operational',
      runnable: context.provider.state !== 'unconfigured',
      provider: 'gemini',
      requirements: ['GEMINI_API_KEY'],
      evidence: ['tests/unit/gemini-provider.test.ts', 'tests/e2e/intelligence.spec.ts'],
      permission: 'member',
    },
    {
      id: 'streaming_replies',
      name: 'Streaming assistant replies',
      description:
        'Gemini text deltas stream into the conversation and are persisted as one reply.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: [
        'tests/unit/chat-service.test.ts',
        'tests/unit/client-chat-stream.test.ts',
        'tests/component/conversation-stream.test.tsx',
      ],
      permission: 'member',
    },
    {
      id: 'conversation_context',
      name: 'Multi-turn conversation context',
      description: 'Recent completed turns are sent to Gemini within bounded context limits.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: context.storageReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Durable conversation storage', 'Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts', 'tests/unit/context.test.ts'],
      permission: 'member',
    },
    {
      id: 'generation_cancellation',
      name: 'Generation cancellation',
      description: 'Stopping a reply aborts the provider stream and preserves the partial reply.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts', 'tests/component/conversation-stream.test.tsx'],
      permission: 'member',
    },
    {
      id: 'reply_retry',
      name: 'Failed reply retry',
      description:
        'A failed, stopped or interrupted reply can be retried without duplicating the prompt.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'conversation_persistence',
      name: 'Durable conversation history',
      description: 'Owner-scoped conversations and messages survive restarts.',
      status: context.storageReady ? 'operational' : 'unavailable',
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable SQLite database'],
      evidence: ['tests/unit/conversation-repository.test.ts', 'tests/e2e/conversations.spec.ts'],
      permission: 'member',
    },
    {
      id: 'browser.session.create',
      name: 'Isolated browser session',
      description:
        'Starts an owner-scoped Chromium session inside Docker with no host filesystem or A E secrets.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Docker daemon', 'Playwright image', 'Active owner preview'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ previewId | url, viewport?, ttlMinutes? }',
      outputSchema: 'BrowserSessionRecord and optional page summary',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.session.inspect',
      name: 'Browser session inspection',
      description:
        'Reads session status, expiry, current page and resource metadata for its owner.',
      status: browserStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Owner-scoped browser storage'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserSessionRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.session.navigate',
      name: 'Scoped browser navigation',
      description:
        'Navigates only within the session origin and preview path, with redirect checks.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId, url | path }',
      outputSchema: 'Page summary and navigation evidence',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.page.inspect',
      name: 'Structured page inspection',
      description:
        'Returns bounded headings, links, buttons, form controls, landmarks, dialogs and tables.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts', 'tests/unit/browser-runner.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserPageSnapshot with accessibility findings',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.interaction.execute',
      name: 'Controlled browser interaction',
      description:
        'Clicks, types, selects, checks, scrolls and waits using accessible locators. No arbitrary JavaScript.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session', 'Owner approval for consequential actions'],
      evidence: ['tests/unit/browser-workflow.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId, action, locator?, value? }',
      outputSchema: 'Action result and updated page summary',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'intelligence.image.understand',
      name: 'Image understanding',
      description:
        'Gemini can inspect owner-uploaded JPEG, PNG and WebP images through the conversation attachment pipeline.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: context.storageReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Owner-scoped image attachment'],
      evidence: ['tests/unit/attachment-validation.test.ts', 'tests/unit/chat-multimodal.test.ts'],
      permission: 'member',
      module: 'intelligence',
      inputSchema: 'Image attachment plus optional text request',
      outputSchema: 'Grounded text observations',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'intelligence.audio.transcribe',
      name: 'Audio transcription',
      description:
        'Gemini receives an explicitly recorded audio attachment and returns a transcript. No confidence score is invented.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: context.storageReady && providerRunnable,
      provider: 'gemini',
      requirements: [
        'Verified Gemini connection',
        'Explicit microphone permission and recording action',
      ],
      evidence: ['tests/unit/chat-multimodal.test.ts'],
      permission: 'member',
      module: 'intelligence',
      inputSchema: 'Audio attachment and transcription request',
      outputSchema: 'Transcript text with provider provenance',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'intelligence.audio.generate',
      name: 'Speech generation',
      description:
        'No text-to-speech model is configured. A E keeps text replies and reports voice output as blocked instead of simulating speech.',
      status: 'unavailable',
      runnable: false,
      provider: 'gemini',
      requirements: ['A configured Gemini TTS model (not configured)'],
      evidence: ['tests/unit/gemini-modalities.test.ts'],
      permission: 'member',
      module: 'intelligence',
      risk: 'low',
      executionSupport: 'none',
      approvalPolicy: 'none',
    },
    {
      id: 'intelligence.document.extract',
      name: 'Document extraction',
      description:
        'UTF-8 text documents are extracted locally with provenance. PDF and Office files are passed to Gemini as native documents without local indexing.',
      status: documentsReady ? provider : 'unavailable',
      runnable: documentsReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Owner-scoped attachment', 'Verified Gemini connection for native documents'],
      evidence: ['tests/unit/attachment-validation.test.ts', 'tests/unit/documents.test.ts'],
      permission: 'member',
      module: 'intelligence',
      inputSchema: 'TXT, Markdown, CSV, JSON, PDF, DOCX, XLSX or PPTX attachment',
      outputSchema: 'Extracted text or provider-native document analysis',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'intelligence.multimodal.context',
      name: 'Bounded multimodal context',
      description:
        'Completed messages keep attachment references, and only a bounded number of image parts is sent to Gemini.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: context.storageReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Conversation storage', 'Verified Gemini connection'],
      evidence: ['tests/unit/chat-multimodal.test.ts', 'tests/unit/context.test.ts'],
      permission: 'member',
      module: 'intelligence',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'development.visual.reference.analyse',
      name: 'Visual reference analysis',
      description:
        'Analyses a reference image or browser screenshot and returns grounded observations. Implementation changes still require the existing plan and approval path.',
      status: developmentStorage ? provider : 'unavailable',
      runnable: developmentStorage && providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Owner-scoped screenshot or image'],
      evidence: ['tests/unit/chat-multimodal.test.ts'],
      permission: 'member',
      module: 'development',
      inputSchema: 'Image attachment plus implementation question',
      outputSchema: 'Observations and suggested changes without direct file mutation',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'plan',
    },
    {
      id: 'browser.workflow.plan',
      name: 'Browser workflow planning',
      description:
        'Gemini proposes a browser workflow that is validated locally for target origin, locators and risk before approval.',
      status: browserPlanStatus,
      runnable: browserReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Active browser session', 'Verified Gemini connection'],
      evidence: ['tests/unit/browser-planner.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: 'Natural-language browser task and session id',
      outputSchema: 'Validated BrowserWorkflowDraft',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'browser.workflow.create',
      name: 'Reusable browser workflow',
      description:
        'Validates an ordered workflow against session ownership, target origin and risk policy.',
      status: browserStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Owner-scoped browser session'],
      evidence: ['tests/unit/browser-workflow.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId, description, steps, expectedOutcomes }',
      outputSchema: 'BrowserWorkflowDetail',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.workflow.execute',
      name: 'Approved workflow execution',
      description:
        'Executes workflow steps in order and stops on failure. Consequential steps require a bound approval.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active browser session', 'Fresh approval when required'],
      evidence: ['tests/unit/browser-workflow.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ workflowId }',
      outputSchema: 'BrowserWorkflowRunRecord with evidence',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
    },
    {
      id: 'browser.workflow.verify',
      name: 'Evidence-based verification',
      description:
        'Verifies expected URL, title, text, element and console/network outcomes rather than screenshots alone.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Executed workflow with expected outcomes'],
      evidence: ['tests/unit/browser-workflow.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ workflowId }',
      outputSchema: 'passed | failed | partially_verified | blocked | cancelled | expired',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.screenshot.capture',
      name: 'Browser screenshot evidence',
      description: 'Captures PNG evidence inside the owner workspace and records its SHA-256 hash.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserEvidenceReference',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.console.inspect',
      name: 'Console diagnostics',
      description: 'Captures bounded console errors and warnings with redacted text and locations.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts', 'tests/unit/browser-runner.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserConsoleEvent[]',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.network.inspect',
      name: 'Network diagnostics',
      description:
        'Captures bounded status, resource type, timing and failure category with redacted URLs.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts', 'tests/unit/browser-runner.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserNetworkEvent[]',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.accessibility.inspect',
      name: 'Practical accessibility inspection',
      description:
        'Reports automated findings such as missing labels, accessible names, alt text and heading order.',
      status: browserStatus,
      runnable: browserReady,
      provider: 'docker',
      requirements: ['Active isolated browser session'],
      evidence: ['tests/unit/browser-session.test.ts', 'tests/unit/browser-runner.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserAccessibilityFinding[]',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.evidence.retrieve',
      name: 'Owner-scoped evidence retrieval',
      description: 'Serves screenshots only to the owner of the originating browser session.',
      status: browserStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Owner-scoped browser session'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ evidenceId }',
      outputSchema: 'PNG screenshot',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'browser.session.stop',
      name: 'Browser session termination',
      description: 'Stops or revokes the isolated browser process and records the terminal state.',
      status: browserStatus,
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Owner-scoped browser session'],
      evidence: ['tests/unit/browser-session.test.ts'],
      permission: 'member',
      module: 'browser',
      inputSchema: '{ sessionId }',
      outputSchema: 'BrowserSessionRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
    },
    {
      id: 'jobs.durable_queue',
      name: 'Durable background jobs',
      description:
        'Owner-scoped jobs persist across restarts with priority, dependencies, expiry, cancellation, pause, retry and dead-letter states.',
      status: context.jobs?.storageReady ? 'operational' : 'unavailable',
      runnable: context.jobs?.storageReady === true,
      provider: 'internal',
      requirements: ['Writable job store', 'Owner session'],
      evidence: ['tests/unit/job-service.test.ts', 'tests/unit/waterflow-outbox.test.ts'],
      permission: 'member',
      module: 'jobs',
      inputSchema: 'Registered job type plus validated payload',
      outputSchema: 'JobRecord with lifecycle events and durable Waterflow events',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'jobs.scheduler',
      name: 'Intelligent scheduling',
      description:
        'Timezone-aware daily, weekly, monthly, interval and one-time schedules with missed-run policies and catch-up.',
      status: context.jobs?.storageReady
        ? context.jobs.workerState === 'running'
          ? 'operational'
          : 'configured_unverified'
        : 'unavailable',
      runnable: context.jobs?.storageReady === true,
      provider: 'internal',
      requirements: ['Writable job store', 'Background worker or manual tick'],
      evidence: ['tests/unit/job-schedule.test.ts', 'tests/unit/job-service.test.ts'],
      permission: 'member',
      module: 'jobs',
      inputSchema: 'Schedule timing, owner time zone and registered job type',
      outputSchema: 'JobSchedule with durable runs and next execution',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'notifications.in_app',
      name: 'Durable owner notifications',
      description:
        'Owner-scoped in-app notifications with categories, priorities, read and archive state, deduplication and retention.',
      status: context.jobs?.storageReady ? 'operational' : 'unavailable',
      runnable: context.jobs?.storageReady === true,
      provider: 'internal',
      requirements: ['Writable notification store', 'Owner session'],
      evidence: ['tests/unit/notification-service.test.ts'],
      permission: 'member',
      module: 'notifications',
      inputSchema: 'Category, priority, title, message and optional related job or schedule',
      outputSchema: 'NotificationRecord with delivery records',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'notifications.browser',
      name: 'Browser notifications',
      description:
        'Client-side delivery is acknowledged only after the browser displays an enabled notification.',
      status: context.jobs?.storageReady ? 'configured_unverified' : 'unavailable',
      runnable: context.jobs?.storageReady === true,
      provider: 'internal',
      requirements: ['Browser notification permission', 'Owner-enabled browser channel'],
      evidence: ['tests/unit/notification-service.test.ts', 'tests/e2e/jobs.spec.ts'],
      permission: 'member',
      module: 'notifications',
      inputSchema: 'Pending browser delivery',
      outputSchema: 'Acknowledged delivery status',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    ...PERSONAL_OPERATIONS.map((operation): CapabilityRecord => {
      const definition = personalServiceById(operation.serviceId);
      const ready = personalReady.has(operation.serviceId);
      const verified = personalVerified.has(operation.serviceId);
      const risk: CapabilityRecord['risk'] =
        operation.operation === 'google.gmail.send' ||
        operation.operation.startsWith('google.calendar.event.')
          ? 'high'
          : operation.operation.startsWith('google.contacts.')
            ? 'medium'
            : operation.mutating
              ? 'medium'
              : 'low';
      const readableName = operation.operation
        .replace(/^google\./, '')
        .split('.')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
      return {
        id: operation.operation,
        name: readableName,
        description: operation.description,
        status: ready ? (verified ? 'operational' : 'configured_unverified') : 'unavailable',
        runnable: ready,
        provider: 'google',
        requirements: [
          ...(definition?.requiredApis ?? []),
          ...(operation.approvalRequired ? ['Explicit owner approval for the exact payload'] : []),
        ],
        evidence: [
          'tests/unit/google-personal-adapters.test.ts',
          'tests/unit/google-personal-service.test.ts',
        ],
        permission: 'member',
        module: 'google-personal',
        inputSchema: 'Operation-specific Google personal input',
        outputSchema: 'PersonalOperationResult with verified provider state',
        risk,
        executionSupport: 'adapter',
        approvalPolicy: operation.approvalRequired ? 'task' : 'none',
      };
    }),
    ...CLOUD_OPERATIONS.map((operation): CapabilityRecord => {
      const service = CLOUD_SERVICES.find((entry) => entry.id === operation.serviceId);
      const ready = cloudReadyOperations.has(operation.operation);
      const verified = !operation.mutating && cloudVerifiedServices.has(operation.serviceId);
      const readableName = operation.operation
        .replace(/^google\.(cloud|firebase)\./, '')
        .split('.')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
      return {
        id: operation.operation,
        name: `Cloud: ${readableName}`,
        description: operation.description,
        status: ready ? (verified ? 'operational' : 'configured_unverified') : 'unavailable',
        runnable: ready,
        provider: 'google',
        requirements: [
          ...(service?.requiredApis ?? []),
          ...(operation.mutating
            ? [
                'Google Cloud operations service account',
                'Explicit owner approval for the exact payload',
              ]
            : ['Google Cloud OAuth read scope']),
        ],
        evidence: [
          'tests/unit/google-cloud-service.test.ts',
          'tests/unit/google-cloud-adapters.test.ts',
          'tests/unit/google-cloud-jobs.test.ts',
        ],
        permission: 'member',
        module: 'google-cloud',
        inputSchema: 'Operation-specific Google Cloud input',
        outputSchema: 'CloudOperationResult with provider read-back evidence',
        risk: operation.risk,
        executionSupport: 'adapter',
        approvalPolicy: operation.approvalRequired ? 'task' : 'none',
      };
    }),
    ...DIGITAL_OPERATIONS.map((operation): CapabilityRecord => {
      const ready = digitalReadyOperations.has(operation.operation);
      const verified = digitalVerifiedProviders.has(operation.provider);
      const readableName = operation.operation
        .replace(/^google\.(digital|youtube|analytics|search_console|ads|maps)\./, '')
        .split('.')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
      return {
        id: operation.operation,
        name: `Digital: ${readableName}`,
        description: operation.description,
        status: ready ? (verified ? 'operational' : 'configured_unverified') : 'unavailable',
        runnable: ready,
        provider: 'google',
        requirements: [
          operation.credential === 'api_key'
            ? 'Server-only Google Maps API key'
            : operation.credential === 'oauth_developer_token'
              ? 'Google OAuth project access plus an explicit Ads API version; developer token optional'
              : 'Exact Google OAuth scope',
          ...(operation.approvalRequired ? ['Explicit owner approval for the exact payload'] : []),
          ...(operation.financial ? ['Financial impact review before approval'] : []),
        ],
        evidence: [
          'tests/unit/google-digital-service.test.ts',
          'tests/unit/google-digital-adapters.test.ts',
          'tests/unit/google-digital-jobs.test.ts',
        ],
        permission: 'member',
        module: 'google-digital',
        inputSchema: 'Operation-specific Google digital input',
        outputSchema: 'DigitalOperationResult with provider observation and limitations',
        risk: operation.risk,
        executionSupport: 'adapter',
        approvalPolicy: operation.approvalRequired ? 'task' : 'none',
      };
    }),
    {
      id: 'multimodal.image_generation',
      name: 'Image generation',
      description:
        'Generates real image bytes through the configured Google image model, then stores them as owner-scoped conversation assets with provenance.',
      status: imageGenerationStatus,
      runnable: imageGenerationStatus === 'operational',
      provider: 'gemini',
      requirements: [
        'Verified Gemini text connection',
        `Configured image model (${multimodal?.imageModel ?? 'GEMINI_IMAGE_MODEL'})`,
        'A real image artifact to verify the image path',
      ],
      evidence: ['tests/unit/gemini-modalities.test.ts', 'tests/unit/multimodal-service.test.ts'],
      permission: 'member',
      module: 'multimodal',
      inputSchema: 'Prompt, aspect ratio and 1–4 outputs',
      outputSchema: 'Owner-scoped image asset with provider/model provenance',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'multimodal.image_editing',
      name: 'Image editing',
      description:
        'Creates a new image version from an existing conversation image without overwriting the original.',
      status: imageEditingStatus,
      runnable: imageEditingStatus === 'operational',
      provider: 'gemini',
      requirements: [
        'Verified Gemini text connection',
        'Configured GEMINI_IMAGE_EDIT_MODEL',
        'Owner-owned source image in the same conversation',
      ],
      evidence: ['tests/unit/multimodal-service.test.ts'],
      permission: 'member',
      module: 'multimodal',
      inputSchema: 'Source attachment, edit prompt and aspect ratio',
      outputSchema: 'New image asset version linked to its parent',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'multimodal.audio_transcription',
      name: 'Audio transcription',
      description:
        'Transcribes owner-scoped audio through the verified Gemini provider. The transcript is editable before it becomes a message.',
      status: transcriptionStatus,
      runnable: transcriptionStatus === 'operational',
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Writable attachment storage'],
      evidence: ['tests/unit/attachment-analysis.test.ts', 'tests/unit/chat-multimodal.test.ts'],
      permission: 'member',
      module: 'multimodal',
      inputSchema: 'Audio attachment under the configured duration and size limit',
      outputSchema: 'Transcript stored on the attachment',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'video.narration_browser',
      name: 'Browser narration preview',
      description:
        'Reads a narration script aloud with the device speech engine. It is a client-side preview and produces no downloadable audio file.',
      status: browserNarrationStatus,
      runnable: browserNarrationStatus === 'operational',
      provider: 'internal',
      requirements: ['Device SpeechSynthesis support', 'An editable narration script'],
      evidence: ['tests/unit/video-service.test.ts'],
      permission: 'member',
      module: 'video',
      inputSchema: 'Narration script, rate, pitch and optional language',
      outputSchema: 'Device speech playback with no stored artifact',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'video.narration_generation',
      name: 'Generated narration audio',
      description:
        'Sends an accepted narration script to the configured Gemini TTS model, validates the WAV container and stores the audio with project provenance.',
      status: serverNarrationStatus,
      runnable: serverNarrationStatus === 'operational',
      provider: 'gemini',
      requirements: [
        'Verified Gemini connection',
        'Configured GEMINI_TTS_MODEL',
        'A real speech artifact to verify the audio path',
      ],
      evidence: ['tests/unit/video-service.test.ts'],
      permission: 'member',
      module: 'video',
      inputSchema: 'Accepted narration script, supported voice and optional language',
      outputSchema: 'Validated WAV attachment linked to the narration script and project',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'video.production_exports',
      name: 'Video thumbnails, filmstrips and presets',
      description:
        'Extracts thumbnails and filmstrip frames locally in the browser, stores validated derived images with provenance and records export presets for real MediaRecorder output.',
      status: videoProductionStatus,
      runnable: videoProductionStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Writable attachment and video project storage',
        'A supported browser canvas decoder',
        'Real exported video bytes before export provenance is recorded',
      ],
      evidence: ['tests/unit/video-service.test.ts', 'tests/unit/video-media.test.ts'],
      permission: 'member',
      module: 'video',
      inputSchema: 'Source video, frame time, thumbnail or filmstrip metadata and export preset',
      outputSchema: 'Validated derived images, immutable project versions and export provenance',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'notifications.email',
      name: 'Email notifications',
      description:
        'An adapter contract exists, but no email provider is configured or verified. Email is unavailable.',
      status: 'unavailable',
      runnable: false,
      provider: 'none',
      requirements: ['Owner-configured email adapter'],
      evidence: ['tests/unit/notification-service.test.ts'],
      permission: 'member',
      module: 'notifications',
      inputSchema: 'Email notification message',
      outputSchema: 'Unavailable delivery status',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },

    {
      id: 'three.procedural_modelling',
      name: 'Procedural 3D modelling',
      description:
        'Creates, edits and validates 3D objects, materials, lighting, cameras and environments in a browser WebGL viewport.',
      status: threeStatus,
      runnable: threeStatus === 'operational',
      provider: 'internal',
      requirements: ['WebGL-capable browser', 'An owner 3D project'],
      evidence: ['tests/unit/three-service.test.ts', 'tests/e2e/three-studio.spec.ts'],
      permission: 'member',
      module: 'three',
      inputSchema: 'Validated scene document or allowlisted procedural DSL',
      outputSchema: 'Immutable scene version with object, material and triangle metrics',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    {
      id: 'three.animation_and_interaction',
      name: '3D animation and interaction',
      description:
        'Evaluates keyframed transforms, click and keyboard interactions, collectible scoring and first-person movement in the browser preview.',
      status: threeStatus,
      runnable: threeStatus === 'operational',
      provider: 'internal',
      requirements: ['WebGL-capable browser', 'A scene with animations or interactions'],
      evidence: ['tests/unit/three-service.test.ts', 'tests/e2e/three-studio.spec.ts'],
      permission: 'member',
      module: 'three',
      inputSchema: 'Keyframed tracks and validated interaction definitions',
      outputSchema: 'Interactive browser preview and complete scene JSON export',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    {
      id: 'three.export',
      name: '3D asset export',
      description:
        'Exports the saved scene as GLB, glTF, OBJ or complete JSON, validates the uploaded artifact and records export provenance.',
      status: threeStatus,
      runnable: threeStatus === 'operational',
      provider: 'internal',
      requirements: ['Saved scene version', 'Browser export support'],
      evidence: ['tests/unit/three-service.test.ts'],
      permission: 'member',
      module: 'three',
      inputSchema: 'GLB, glTF, OBJ or JSON attachment matching a saved version',
      outputSchema: 'Owner-scoped downloadable asset with recorded version provenance',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'game.playable_creation',
      name: 'Playable game creation',
      description:
        'Creates owner-scoped 2D and 3D games from validated templates, with entities, behaviours, objectives, levels, NPC dialogue and touch controls in an isolated runtime.',
      status: gameStatus,
      runnable: gameStatus === 'operational',
      provider: 'internal',
      requirements: ['An owner game project', 'A WebGL-capable browser for 3D levels'],
      evidence: ['tests/unit/game-service.test.ts', 'tests/e2e/game-studio.spec.ts'],
      permission: 'member',
      module: 'game',
      inputSchema: 'Validated game project document or supported template',
      outputSchema: 'Versioned game project with a playable preview',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    {
      id: 'game.assistant',
      name: 'AI game design and patching',
      description:
        'Asks the verified Gemini provider for a complete validated game draft or a small allowlisted project patch.',
      status: gameAssistantStatus,
      runnable: gameAssistantStatus === 'operational',
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'A validated game project'],
      evidence: ['tests/unit/game-service.test.ts'],
      permission: 'member',
      module: 'game',
      inputSchema: 'Game brief or targeted instruction with the expected project version',
      outputSchema: 'Unsaved generated draft or a new validated game version',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'game.build_pipeline',
      name: 'Game build pipeline',
      description:
        'Queues a durable build job, embeds referenced assets and produces a self-contained HTML game with a recorded hash and size.',
      status: gameBuildStatus,
      runnable: gameBuildStatus === 'operational',
      provider: 'internal',
      requirements: ['Built game runtime bundle', 'A saved game version', 'Durable job worker'],
      evidence: ['tests/unit/game-service.test.ts', 'tests/e2e/game-studio.spec.ts'],
      permission: 'member',
      module: 'game',
      inputSchema: 'Saved project version',
      outputSchema: 'Owner-scoped downloadable HTML build with provenance',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    {
      id: 'game.three_integration',
      name: '3D Studio scene import',
      description:
        'Imports an owner 3D Studio scene version into a game level and records its exact source version.',
      status:
        gameStatus === 'operational' && threeStatus === 'operational'
          ? 'operational'
          : 'unavailable',
      runnable: gameStatus === 'operational' && threeStatus === 'operational',
      provider: 'internal',
      requirements: ['A game project', 'A saved 3D Studio project'],
      evidence: ['tests/unit/game-service.test.ts'],
      permission: 'member',
      module: 'game',
      inputSchema: 'Game level id and 3D Studio project id',
      outputSchema: 'New game version containing the 3D scene snapshot',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'credentials.import',
      name: 'Encrypted credential import',
      description:
        'Parses .env or .txt assignments, previews every variable without revealing values, and stores selected credentials with AES-256-GCM encryption.',
      status: credentialsStatus,
      runnable: credentialsStatus === 'operational',
      provider: 'internal',
      requirements: [
        'A_E_TOKEN_ENCRYPTION_KEY',
        'Owner session',
        'Explicit replacement confirmation',
      ],
      evidence: ['tests/unit/vault-service.test.ts', 'tests/e2e/credentials.spec.ts'],
      permission: 'admin',
      module: 'vault',
      inputSchema: '.env or .txt KEY=value content with an explicit selection',
      outputSchema: 'Encrypted credential records, provenance batch and audit events',
      risk: 'high',
      executionSupport: 'internal',
      approvalPolicy: 'task',
      verification: 'e2e',
    },
    {
      id: 'credentials.provider_health',
      name: 'Provider credential health',
      description:
        'Reports configured, validated and verified provider states from real credential resolution and bounded live checks.',
      status: credentialProviderStatus,
      runnable: credentialsReady,
      provider: 'internal',
      requirements: ['Configured provider credentials', 'A live validation for VERIFIED state'],
      evidence: ['tests/unit/vault-service.test.ts', 'tests/e2e/credentials.spec.ts'],
      permission: 'admin',
      module: 'vault',
      inputSchema: 'Provider id',
      outputSchema: 'Honest provider state, missing credentials, validation time and capabilities',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'e2e',
    },
    {
      id: 'email.account.connect',
      name: 'Read-only Gmail account connection',
      description:
        'Connects one Gmail account through Google OAuth with identity and gmail.readonly scopes. The account is marked connected only after a real Gmail profile call succeeds. Tokens are encrypted and never returned to the browser.',
      status: emailAccountStatus,
      runnable: emailAccountStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Google OAuth client configuration',
        'A_E_TOKEN_ENCRYPTION_KEY',
        'Explicit Google consent for gmail.readonly',
        'Successful Gmail profile verification',
      ],
      evidence: [
        'tests/unit/email-intelligence-classification.test.ts',
        'tests/unit/email-intelligence-service.test.ts',
      ],
      permission: 'admin',
      module: 'email-intelligence',
      inputSchema: '{ loginHint? }',
      outputSchema: 'Google authorization URL and granted scopes',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
      verification: 'unit',
    },
    {
      id: 'email.discovery.scan',
      name: 'Gmail account discovery scan',
      description:
        'Scans authorised Gmail metadata through the durable job queue, classifies sender-domain and subject evidence, and records only the evidence needed for discovery. Message bodies are never stored.',
      status: emailScanStatus,
      runnable: emailScanStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Connected Gmail account with gmail.readonly',
        'Writable email intelligence store',
        'Writable durable job scheduler',
      ],
      evidence: ['tests/unit/email-intelligence-service.test.ts'],
      permission: 'member',
      module: 'email-intelligence',
      inputSchema: '{ accountId, mode?, trigger? }',
      outputSchema: 'EmailScanRecord and discovered services',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'email.discovery.review',
      name: 'Email discovery review and evidence trail',
      description:
        'Lists discovered services with confidence, evidence categories, account association and a per-service evidence trail. Dismissal suppresses an association without deleting the audit trail.',
      status: emailDiscoveryStatus,
      runnable: emailDiscoveryStatus === 'operational',
      provider: 'internal',
      requirements: ['At least one completed discovery scan'],
      evidence: [
        'tests/unit/email-intelligence-classification.test.ts',
        'tests/unit/email-intelligence-service.test.ts',
      ],
      permission: 'member',
      module: 'email-intelligence',
      inputSchema: '{ serviceKey?, confidence?, category? }',
      outputSchema: 'EmailDiscoveryGroup[] and EmailEvidenceRecord[]',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'email.discovery.retention',
      name: 'Email discovery retention cleanup',
      description:
        'Deletes derived evidence older than each account retention period and removes discoveries left without evidence. Disconnecting Gmail preserves discoveries until the owner explicitly deletes them.',
      status: emailReady ? 'operational' : 'unavailable',
      runnable: emailReady,
      provider: 'internal',
      requirements: ['Writable email intelligence store'],
      evidence: ['tests/unit/email-intelligence-service.test.ts'],
      permission: 'admin',
      module: 'email-intelligence',
      inputSchema: '{ accountId? }',
      outputSchema: 'Removed evidence and discovery counts',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.workspace.manage',
      name: 'Business intelligence workspace',
      description:
        'Creates an owner-scoped business workspace for market research, competitor evidence, customer hypotheses, opportunities, growth plans and reports. A workspace record is not proof of commercial viability.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'admin',
      module: 'business-intelligence',
      inputSchema: '{ name, businessName, industry?, geography?, stage? }',
      outputSchema: 'BusinessWorkspaceRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.market.research',
      name: 'Market and industry research',
      description:
        'Launches an existing research investigation for an industry, geography, segment or market question, preserving the research engine citations and limitations. External research requires a verified search provider.',
      status: businessResearchStatus,
      runnable: businessResearchStatus === 'operational',
      provider: 'internal',
      requirements: ['Writable business intelligence store', 'Verified external research provider'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, researchKind, industry?, country?, segment? }',
      outputSchema: 'MarketResearchRecord linked to a ResearchProjectRecord',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.competitor.track',
      name: 'Competitor intelligence and comparison',
      description:
        'Stores public competitor profiles, source-backed observations and comparison rows. Missing pricing, private financial performance and market share remain unknown rather than inferred.',
      status: businessResearchStatus,
      runnable: businessResearchStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Writable business intelligence store',
        'Public-source research provider for discovery',
      ],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, competitorId?, observation? }',
      outputSchema: 'CompetitorRecord, CompetitorObservationRecord or CompetitorComparison',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.customer.research',
      name: 'Customer demand and persona hypotheses',
      description:
        'Records observed public evidence separately from inferred persona characteristics. A research-derived persona remains a hypothesis until authorised customer data supports it.',
      status: businessResearchStatus,
      runnable: businessResearchStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Writable business intelligence store',
        'Public evidence for source-backed research',
      ],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema:
        '{ workspaceId, segmentName, problemStatement, observedEvidence?, inferredCharacteristics? }',
      outputSchema: 'CustomerResearchRecord with explicit evidence level',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.model.analyze',
      name: 'Business model analysis',
      description:
        'Structures revenue sources, cost assumptions, distribution, acquisition, retention, operational requirements, advantages, constraints and scenarios without presenting projections as guaranteed outcomes.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, name, modelType, assumptions?, scenarios? }',
      outputSchema: 'BusinessModelRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.opportunity.manage',
      name: 'Opportunity discovery and validation',
      description:
        'Saves evidence-backed opportunities with difficulty, resources, risks and a validation experiment. The validation priority is not a claim of commercial viability. Opportunities can be converted into planning tasks or research monitors.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, title, description, validationExperiment }',
      outputSchema: 'OpportunityRecord and optional OpportunityConversion',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.growth.plan',
      name: 'Measurable business growth plans',
      description:
        'Creates growth plans with baseline, targets, milestones, dependencies, risks and review schedules. A plan cannot be marked complete without verified milestones and a recorded verified result.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, title, objective, horizon, milestones }',
      outputSchema: 'GrowthPlanRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.marketing.experiment',
      name: 'Marketing experiments',
      description:
        'Plans measurable marketing experiments with hypothesis, audience, channel, resources, success metric and measurement period. A planned experiment is never reported as executed; completion requires a recorded verified result.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, title, hypothesis, channel, successMetric }',
      outputSchema: 'MarketingExperimentRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.report.generate',
      name: 'Executive business intelligence reports',
      description:
        'Builds versioned executive reports from stored evidence with citations, findings, opportunities, risks, recommendations, experiments and explicit unknowns. It does not invent missing market or financial data.',
      status: businessReady ? 'operational' : 'unavailable',
      runnable: businessReady,
      provider: 'internal',
      requirements: ['Writable business intelligence store', 'Stored evidence for cited findings'],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'member',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, reportType, researchId? }',
      outputSchema: 'BusinessReportRecord with preserved version and citations',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.monitor.manage',
      name: 'Continuous business monitoring',
      description:
        'Creates and controls business monitoring through the existing research monitor scheduler. It reuses source-change detection and duplicate suppression; it does not introduce another scheduler.',
      status: businessResearchStatus,
      runnable: businessResearchStatus === 'operational',
      provider: 'internal',
      requirements: [
        'Writable business intelligence store',
        'Existing research monitoring scheduler',
      ],
      evidence: ['tests/unit/business-intelligence-service.test.ts'],
      permission: 'admin',
      module: 'business-intelligence',
      inputSchema: '{ workspaceId, monitorType, target, cadence }',
      outputSchema: 'BusinessMonitorRecord linked to ResearchMonitor',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'business.execution.run',
      name: 'Approval-gated business execution',
      description:
        'Plans owner-scoped business actions, gates consequential actions behind exact owner approvals, runs them through durable jobs, and verifies each persisted outcome. Planning is not execution and a queued job is not a completed outcome.',
      status: executionOperational
        ? 'operational'
        : executionReady
          ? 'configured_unverified'
          : 'unavailable',
      runnable: executionOperational,
      provider: 'internal',
      requirements: [
        'Writable business execution store',
        'Enabled action capabilities',
        'Running durable job worker',
      ],
      evidence: ['tests/unit/business-execution-service.test.ts'],
      permission: 'admin',
      module: 'business-execution',
      inputSchema: '{ organisationId, objective, sourceType?, sourceId?, steps? }',
      outputSchema: 'ExecutionView with steps, attempts, verifications and events',
      risk: 'high',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
      verification: 'integration',
    },
    {
      id: 'growth.campaign.manage',
      name: 'Growth campaigns and measured acquisition',
      description:
        'Plans campaigns, versions content, records attributed leads, runs experiments and stores performance metrics with provenance. External publishing, sending and spend remain unavailable without a connected provider and exact approval.',
      status: growthReady ? 'operational' : 'unavailable',
      runnable: growthReady,
      provider: 'internal',
      requirements: [
        'Writable growth operations store',
        'Enabled growth execution actions for internal actions',
      ],
      evidence: ['tests/unit/growth-operations-service.test.ts'],
      permission: 'admin',
      module: 'growth-operations',
      inputSchema: '{ organisationId, campaignId?, segmentId?, metrics? }',
      outputSchema: 'GrowthOverview, campaign versions, leads, experiments, analytics and reports',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'task',
      verification: 'integration',
    },
    {
      id: 'growth.integrations.analytics',
      name: 'Verified growth analytics ingestion',
      description:
        'Reads GA4 and Search Console through the existing Google OAuth and VAULT-backed connection, normalises observations with provenance, deduplicates repeated syncs and records sync runs. Provider verification is required before data is accepted.',
      status: growthReady ? 'configured_unverified' : 'unavailable',
      runnable: growthReady,
      provider: 'google',
      requirements: [
        'Connected Google account with the exact read-only scope',
        'Verified GA4 property or Search Console site',
        'Writable growth operations store',
        'Running durable job worker for scheduled sync',
      ],
      evidence: ['tests/unit/growth-integrations-service.test.ts'],
      permission: 'admin',
      module: 'growth-operations',
      inputSchema: '{ organisationId, provider, propertyRef }',
      outputSchema:
        'External sources, normalised observations, sync runs and provider-specific analytics',
      risk: 'low',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'integration',
    },
    {
      id: 'operations.organisation.manage',
      name: 'Business organisation and departments',
      description:
        'Creates owner-scoped organisations, departments, teams, roles and responsibilities. Department templates are configurable and a solo business is not forced into a fictional employee structure.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'admin',
      module: 'business-operations',
      inputSchema: '{ organisationId, department, role, responsibility }',
      outputSchema: 'BusinessOrganisationRecord, BusinessDepartmentRecord or BusinessRoleRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'operations.project.manage',
      name: 'Operational projects and tasks',
      description:
        'Creates operational projects whose tasks live in the existing planning task system. Task completion is read back from planning; an approval-required task cannot be completed before approval.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store', 'Planning task storage'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, project, tasks, roleId, dueAt }',
      outputSchema: 'ProjectView with planning task status',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'task',
      verification: 'unit',
    },
    {
      id: 'operations.crm.manage',
      name: 'Operational CRM and sales pipeline',
      description:
        'Stores owner-scoped leads, prospects, customers, interactions and sales opportunities. Logging an interaction or drafting an email does not send anything.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, contact, interaction, opportunity }',
      outputSchema: 'CRM records with explicit stage and value state',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'operations.finance.record',
      name: 'Budgets and manual financial records',
      description:
        'Records owner-entered budgets, revenue and expenses with manual and unverified provenance. It does not read bank balances, fabricate transactions or initiate payments.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, budget, financialEntry }',
      outputSchema: 'BudgetSummary or FinancialEntryRecord',
      risk: 'high',
      executionSupport: 'internal',
      approvalPolicy: 'task',
      verification: 'unit',
    },
    {
      id: 'operations.hr.manage',
      name: 'Workforce planning and candidate records',
      description:
        'Stores role definitions, hiring plans, candidate stages, onboarding checklists, training and review templates. No automated hiring or employment decision is made.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, hiringPlan, candidate, onboarding, training, review }',
      outputSchema: 'HR operational records with explicit stage',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'operations.support.manage',
      name: 'Customer support workflows',
      description:
        'Creates and updates support tickets, notes, escalations and resolutions. A response draft is never sent; external sending requires an approved authorised provider.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, ticket, note, resolution }',
      outputSchema: 'SupportTicketRecord or SupportNoteRecord',
      risk: 'medium',
      executionSupport: 'internal',
      approvalPolicy: 'task',
      verification: 'unit',
    },
    {
      id: 'operations.sop.manage',
      name: 'Policies, procedures and SOP versions',
      description:
        'Creates policies and procedures with steps, responsibilities, review dates and immutable versions. Material changes create a new version and preserve history.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, sop, steps, changeNote }',
      outputSchema: 'BusinessSopRecord with version history',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'task',
      verification: 'unit',
    },
    {
      id: 'operations.kpi.measure',
      name: 'Business KPI measurement and reports',
      description:
        'Defines KPIs with explicit sources, calculations and periods, computes them from stored records and records snapshots. Missing data is reported as unavailable.',
      status: operationsReady ? 'operational' : 'unavailable',
      runnable: operationsReady,
      provider: 'internal',
      requirements: ['Writable business operations store', 'Stored operational records'],
      evidence: ['tests/unit/business-operations-service.test.ts'],
      permission: 'member',
      module: 'business-operations',
      inputSchema: '{ organisationId, kpiDefinition, reportType }',
      outputSchema: 'KpiResult or OperationalReportRecord',
      risk: 'low',
      executionSupport: 'internal',
      approvalPolicy: 'none',
      verification: 'unit',
    },
    {
      id: 'three.assistant',
      name: 'AI 3D scene generation',
      description:
        'Asks the verified Gemini provider for an allowlisted procedural scene script or a small validated scene patch, then compiles it in the restricted 3D sandbox.',
      status: threeAssistantStatus,
      runnable: threeAssistantStatus === 'operational',
      provider: 'gemini',
      requirements: ['Verified Gemini connection', 'Validated scene compilation'],
      evidence: ['tests/unit/three-service.test.ts'],
      permission: 'member',
      module: 'three',
      inputSchema: 'Scene brief or targeted change instruction with expected project version',
      outputSchema: 'Unsaved generated draft or a new validated scene version',
      risk: 'medium',
      executionSupport: 'adapter',
      approvalPolicy: 'none',
      verification: 'unit',
    },
  ];

  const skillRecords: CapabilityRecord[] = (context.skills?.records ?? []).map((skill) => ({
    id: skill.id,
    name: skill.name,
    description: skill.description,
    status: skill.status,
    runnable: skill.runnable,
    provider: 'internal',
    requirements: ['Active Skillforge version', 'Passed validation', 'Owner approval'],
    evidence: ['tests/unit/skillforge-service.test.ts'],
    permission: 'admin',
    module: 'skillforge',
    inputSchema: 'Skill manifest input schema',
    outputSchema: 'Skill manifest output schema',
    risk: skill.risk,
    executionSupport: 'adapter',
    approvalPolicy: skill.approvalPolicy,
    verification: 'unit',
  }));

  return [...records, ...skillRecords].map((record) => {
    const evidence = record.evidence.join(' ');
    return {
      ...record,
      configuration:
        record.provider === 'internal'
          ? 'not_required'
          : record.status === 'operational'
            ? 'configured'
            : record.status === 'configured_unverified'
              ? 'unverified'
              : 'unconfigured',
      runtimeAvailability: record.runnable
        ? 'ready'
        : record.status === 'unavailable'
          ? 'unavailable'
          : 'blocked',
      limitations: record.runnable
        ? []
        : [`Not runnable until: ${record.requirements.join('; ')}.`],
      verification: evidence.includes('/e2e/')
        ? 'e2e'
        : evidence.includes('/integration/')
          ? 'integration'
          : 'unit',
    };
  });
}
