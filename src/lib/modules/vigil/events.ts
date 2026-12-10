import { sanitiseEvidence, sanitiseSecurityText } from './redaction';
import {
  SECURITY_EVENT_CATEGORIES,
  SECURITY_SEVERITIES,
  type SecurityEvent,
  type SecurityEventCategory,
  type SecurityOutcome,
  type SecuritySeverity,
} from './types';

export interface AuditEventSource {
  id: string;
  eventType: string;
  outcome: string;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface OutboxEventSource {
  eventId: string;
  topic: string;
  source: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

const SECURITY_TOPIC_PREFIXES = [
  'job.',
  'development.',
  'browser.',
  'planning.',
  'task.',
  'waterflow.',
  'multimodal.',
  'studio.',
  'video.',
  'game.',
  'credential.',
  'provider.',
  'vault.',
];

const EVENT_LABELS: Record<string, string> = {
  'account.login_failed': 'Owner account authentication failed',
  'account.login_succeeded': 'Owner account authenticated',
  'account.password_change_failed': 'Owner password change was rejected',
  'account.password_changed': 'Owner password changed',
  'account.profile_updated': 'Owner profile changed',
  'account.session_revoked': 'Owner session revoked',
  'owner.bootstrap_created': 'Owner profile bootstrapped',
  'owner.enrollment_denied': 'Owner enrollment was denied',
  'owner.enrolled': 'Owner account enrolled',
  'google.oauth.connection.started': 'Google OAuth connection started',
  'google.oauth.connection.revoked': 'Google OAuth connection revoked',
  'google.oauth.state_rejected': 'Google OAuth state was rejected',
  'google.oauth.token.refresh_failed': 'Google token refresh failed',
  'google.oauth.token.refreshed': 'Google token refreshed',
  'google.service.disconnected': 'Google service disconnected',
  'job.approval.requested': 'Consequential job requested owner approval',
  'job.approved': 'Owner approved a consequential job',
  'job.rejected': 'Owner rejected a consequential job',
  'job.failed': 'Durable job failed',
  'job.dead_lettered': 'Durable job entered the dead-letter state',
  'job.paused': 'Durable job paused',
  'job.cancelled': 'Durable job cancelled',
  'development.command.approved': 'Development command approved',
  'development.preview.blocked': 'Preview runtime security boundary blocked activity',
  'browser.approval.rejected': 'Browser action approval rejected',
  'waterflow.delivery_failed': 'Waterflow event delivery failed',
  'waterflow.delivery.dead_letter': 'Waterflow event dead-lettered',
  'vigil.rate_limit.exceeded': 'Rate limit denied a request',
  'vigil.authorization.denied': 'Owner-only authorization was denied',
  'vigil.api.security_failed': 'Security-relevant API request was denied',
  'multimodal.image.completed': 'Image generated through the configured provider',
  'multimodal.image.edited': 'Image edited into a new version',
  'multimodal.image.failed': 'Multimodal image operation failed',
  'multimodal.attachment.rejected': 'Multimodal attachment was rejected',
  'multimodal.audio.processing_failed': 'Audio processing failed',
  'multimodal.transcription.failed': 'Audio transcription failed',
  'multimodal.asset.deleted': 'Owner deleted a stored media asset',
  'studio.project.created': 'Owner created a Studio project',
  'studio.project.updated': 'Owner updated a Studio project',
  'studio.project.archived': 'Owner archived a Studio project',
  'studio.project.deleted': 'Owner deleted a Studio project',
  'studio.brand_kit.created': 'Owner created a Studio brand kit',
  'studio.brand_kit.updated': 'Owner updated a Studio brand kit',
  'studio.brand_kit.deleted': 'Owner deleted a Studio brand kit',
  'studio.asset.linked': 'Owner linked an asset into a Studio project',
  'studio.asset.unlinked': 'Owner unlinked an asset from a Studio project',
  'studio.composition.created': 'Owner created a Studio composition',
  'studio.composition.version.saved': 'Owner saved a Studio composition version',
  'studio.composition.version.restored': 'Owner restored a Studio composition version',
  'studio.composition.deleted': 'Owner deleted a Studio composition',
  'studio.export.completed': 'Owner exported a Studio composition',
  'video.project.created': 'Owner created a Video Studio project',
  'video.project.updated': 'Owner updated a Video Studio project',
  'video.project.archived': 'Owner archived a Video Studio project',
  'video.project.deleted': 'Owner deleted a Video Studio project',
  'video.timeline.version.saved': 'Owner saved a Video Studio timeline version',
  'video.timeline.version.restored': 'Owner restored a Video Studio timeline version',
  'video.asset.linked': 'Owner linked media into a Video Studio project',
  'video.asset.unlinked': 'Owner unlinked media from a Video Studio project',
  'video.export.completed': 'Owner exported a Video Studio project',
  'video.assistant.completed': 'Video assistant produced an editable draft',
  'video.assistant.failed': 'Video assistant draft failed',
  'video.narration.script.created': 'Owner created a video narration script',
  'video.narration.script.updated': 'Owner saved a video narration version',
  'video.narration.script.deleted': 'Owner deleted a video narration script',
  'video.narration.accepted': 'Owner accepted a video narration script',
  'video.narration.audio.imported': 'Owner imported narration audio into a video project',
  'video.narration.audio.generated': 'Speech provider generated narration audio',
  'video.thumbnail.created': 'Owner created a derived video thumbnail',
  'video.thumbnail.selected': 'Owner selected a project thumbnail',
  'three.project.created': 'Owner created a 3D Studio project',
  'three.project.updated': 'Owner updated a 3D Studio project',
  'three.project.archived': 'Owner archived a 3D Studio project',
  'three.project.deleted': 'Owner deleted a 3D Studio project',
  'three.scene.version.saved': 'Owner saved a 3D scene version',
  'three.scene.version.restored': 'Owner restored a 3D scene version',
  'three.scene.validation.failed': '3D scene validation failed',
  'three.asset.linked': 'Owner linked an asset into a 3D project',
  'three.asset.unlinked': 'Owner unlinked an asset from a 3D project',
  'three.export.completed': 'Owner exported a 3D asset',
  'three.assistant.completed': '3D assistant produced an editable scene',
  'three.assistant.patched': '3D assistant applied a validated scene patch',
  'three.assistant.failed': '3D assistant operation failed',
  'video.filmstrip.frame.created': 'Owner extracted a filmstrip frame',
  'game.project.created': 'Owner created a Game Studio project',
  'game.project.updated': 'Owner updated a Game Studio project',
  'game.project.archived': 'Owner archived a Game Studio project',
  'game.project.duplicated': 'Owner duplicated a Game Studio project',
  'game.version.saved': 'Owner saved a game version',
  'game.version.restored': 'Owner restored a game version',
  'game.validation.failed': 'Game project validation failed',
  'game.asset.linked': 'Owner linked an asset into a game project',
  'game.asset.unlinked': 'Owner unlinked an asset from a game project',
  'game.build.queued': 'Owner queued a game build',
  'game.build.started': 'Game build started',
  'game.build.completed': 'Game build completed',
  'game.build.failed': 'Game build failed',
  'game.build.cancelled': 'Game build cancelled',
  'game.assistant.completed': 'Game assistant produced an editable project',
  'game.assistant.patched': 'Game assistant applied a validated project patch',
  'game.assistant.failed': 'Game assistant operation failed',
  'game.three.scene.imported': 'Owner imported a 3D Studio scene into a game level',
  'credential.import.previewed': 'Owner previewed a credential import',
  'credential.import.completed': 'Owner imported credentials into the encrypted vault',
  'credential.import.failed': 'Credential import failed',
  'credential.replaced': 'Owner replaced a stored credential',
  'credential.revoked': 'Owner revoked a stored credential',
  'credential.validation.started': 'Provider credential validation started',
  'credential.validation.completed': 'Provider credential validation succeeded',
  'credential.validation.failed': 'Provider credential validation failed',
  'provider.configuration.changed': 'Provider configuration changed',
  'provider.activated': 'Provider was activated after verification',
  'provider.deactivated': 'Provider became unavailable or unverified',
};

function isCategory(value: unknown): value is SecurityEventCategory {
  return (
    typeof value === 'string' && SECURITY_EVENT_CATEGORIES.includes(value as SecurityEventCategory)
  );
}

function isSeverity(value: unknown): value is SecuritySeverity {
  return typeof value === 'string' && SECURITY_SEVERITIES.includes(value as SecuritySeverity);
}

function isOutcome(value: unknown): value is SecurityOutcome {
  return value === 'success' || value === 'failure' || value === 'denied' || value === 'info';
}

function stringValue(value: unknown, max = 500): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

export function isSecurityRelevantTopic(topic: string): boolean {
  return SECURITY_TOPIC_PREFIXES.some((prefix) => topic.startsWith(prefix));
}

function sourceModuleFor(eventType: string): string {
  if (eventType.startsWith('account.') || eventType.startsWith('owner.')) return 'account';
  if (eventType.startsWith('google.')) return 'google';
  if (eventType.startsWith('skillforge.')) return 'skillforge';
  if (eventType.startsWith('job.')) return 'jobs';
  if (eventType.startsWith('development.')) return 'development';
  if (eventType.startsWith('browser.')) return 'browser';
  if (eventType.startsWith('planning.') || eventType.startsWith('task.')) return 'planning';
  if (eventType.startsWith('multimodal.')) return 'multimodal';
  if (eventType.startsWith('studio.')) return 'studio';
  if (eventType.startsWith('video.')) return 'video';
  if (eventType.startsWith('three.')) return 'three';
  if (eventType.startsWith('game.')) return 'game';
  if (eventType.startsWith('credential.') || eventType.startsWith('vault.')) return 'vault';
  if (eventType.startsWith('provider.')) return 'vault';
  if (eventType.startsWith('vigil.')) return 'vigil';
  return eventType.split('.')[0] || 'system';
}

export function categoryFor(eventType: string): SecurityEventCategory {
  if (eventType.includes('login') || eventType.includes('authentication')) return 'authentication';
  if (eventType.includes('session')) return 'session';
  if (eventType.includes('authorization') || eventType.includes('state_rejected')) {
    return 'authorization';
  }
  if (
    eventType.includes('password') ||
    eventType.includes('profile_updated') ||
    eventType.includes('enrolled') ||
    eventType.includes('bootstrap')
  ) {
    return 'permission';
  }
  if (
    eventType.includes('approval') ||
    eventType.includes('approved') ||
    eventType.includes('rejected')
  ) {
    return 'approval';
  }
  if (eventType.startsWith('job.') || eventType.startsWith('task.')) return 'job';
  if (eventType.startsWith('skillforge.')) return 'skillforge';
  if (eventType.startsWith('development.preview') || eventType.startsWith('browser.')) {
    return 'preview';
  }
  if (
    eventType.startsWith('development.') ||
    eventType.startsWith('video.') ||
    eventType.startsWith('three.') ||
    eventType.startsWith('game.')
  ) {
    return 'workspace';
  }
  if (
    eventType.includes('token') ||
    eventType.includes('credential') ||
    eventType.startsWith('provider.')
  ) {
    return 'credential';
  }
  if (eventType.startsWith('google.') || eventType.includes('oauth')) return 'integration';
  if (eventType.includes('rate_limit')) return 'rate_limit';
  if (eventType.includes('api.security') || eventType.includes('origin')) return 'api_security';
  if (eventType.startsWith('owner.')) return 'administrative';
  if (eventType.includes('config')) return 'configuration';
  return 'system';
}

function severityFor(eventType: string, outcome: SecurityOutcome): SecuritySeverity {
  if (eventType === 'vigil.rate_limit.exceeded' || eventType.includes('api.security')) {
    return 'high';
  }
  if (eventType.includes('approval') && (outcome === 'failure' || outcome === 'denied')) {
    return 'high';
  }
  if (eventType.includes('password') && outcome === 'failure') return 'high';
  if (eventType.includes('token.refresh_failed') || eventType.includes('state_rejected')) {
    return 'medium';
  }
  if (eventType.includes('credential') && (outcome === 'failure' || outcome === 'denied')) {
    return 'high';
  }
  if (eventType.includes('dead_letter')) return 'high';
  if (outcome === 'denied') return 'medium';
  if (outcome === 'failure') return 'medium';
  if (eventType.includes('session_revoked') || eventType.includes('connection.revoked')) {
    return 'low';
  }
  if (outcome === 'success') return 'low';
  return 'info';
}

function resourceFor(metadata: Record<string, unknown>): { type: string; id: string | null } {
  const candidates: Array<[string, string]> = [
    ['skillId', 'skill'],
    ['jobId', 'job'],
    ['sessionId', 'session'],
    ['serviceId', 'integration'],
    ['previewId', 'preview'],
    ['workspaceId', 'workspace'],
    ['researchId', 'research'],
    ['projectId', 'project'],
    ['conversationId', 'conversation'],
    ['documentId', 'document'],
    ['planId', 'plan'],
    ['providerId', 'provider'],
    ['variableName', 'credential'],
    ['resourceId', 'resource'],
  ];
  for (const [key, type] of candidates) {
    const id = stringValue(metadata[key], 200);
    if (id) return { type, id };
  }
  return { type: 'owner', id: null };
}

function correlationFor(metadata: Record<string, unknown>): string | null {
  return (
    stringValue(metadata.requestId, 200) ??
    stringValue(metadata.correlationId, 200) ??
    stringValue(metadata.jobId, 200)
  );
}

function summaryFor(eventType: string): string {
  return EVENT_LABELS[eventType] ?? eventType.replaceAll('.', ' ');
}

function actorFor(metadata: Record<string, unknown>, fallback: string): string {
  return stringValue(metadata.actor, 120) ?? stringValue(metadata.subject, 120) ?? fallback;
}

export function normaliseAuditEvent(row: AuditEventSource): SecurityEvent | null {
  if (row.eventType === 'vigil.security.event') {
    const category = isCategory(row.metadata.category)
      ? row.metadata.category
      : ('system' as const);
    const severity = isSeverity(row.metadata.severity) ? row.metadata.severity : 'info';
    const outcome = isOutcome(row.metadata.outcome) ? row.metadata.outcome : 'info';
    const resource = resourceFor(row.metadata);
    return {
      id: `audit:${row.id}`,
      eventType: stringValue(row.metadata.eventType, 160) ?? row.eventType,
      category,
      severity,
      sourceModule: stringValue(row.metadata.sourceModule, 100) ?? 'vigil',
      actor: actorFor(row.metadata, 'owner'),
      occurredAt: row.createdAt,
      resourceType: stringValue(row.metadata.resourceType, 80) ?? resource.type,
      resourceId: stringValue(row.metadata.resourceId, 200) ?? resource.id,
      outcome,
      correlationId: stringValue(row.metadata.correlationId, 200) ?? row.requestId,
      summary: sanitiseSecurityText(
        stringValue(row.metadata.summary, 500) ?? 'Security event recorded.',
      ),
      evidence: sanitiseEvidence(row.metadata.evidence ?? row.metadata),
      detectionRuleId: stringValue(row.metadata.detectionRuleId, 80),
      origin: 'audit',
    };
  }

  const outcome = isOutcome(row.outcome) ? row.outcome : 'info';
  const resource = resourceFor(row.metadata);
  const category = categoryFor(row.eventType);
  return {
    id: `audit:${row.id}`,
    eventType: row.eventType,
    category,
    severity: severityFor(row.eventType, outcome),
    sourceModule: sourceModuleFor(row.eventType),
    actor: actorFor(row.metadata, 'owner'),
    occurredAt: row.createdAt,
    resourceType: resource.type,
    resourceId: resource.id,
    outcome,
    correlationId: correlationFor(row.metadata) ?? row.requestId,
    summary: summaryFor(row.eventType),
    evidence: sanitiseEvidence(row.metadata),
    detectionRuleId: stringValue(row.metadata.detectionRuleId, 80),
    origin: 'audit',
  };
}

function waterflowOutcome(topic: string): SecurityOutcome {
  if (topic.includes('failed') || topic.includes('dead_letter')) return 'failure';
  if (topic.includes('rejected') || topic.includes('blocked')) return 'denied';
  if (topic.includes('approved') || topic.includes('completed') || topic.includes('succeeded')) {
    return 'success';
  }
  return 'info';
}

function waterflowSeverity(topic: string, outcome: SecurityOutcome): SecuritySeverity {
  if (topic.includes('dead_letter')) return 'high';
  if (topic.includes('preview.blocked')) return 'high';
  if (topic.includes('approval.rejected')) return 'medium';
  if (topic.includes('job.failed')) return 'medium';
  if (topic.includes('delivery.failed')) return 'medium';
  if (outcome === 'denied') return 'medium';
  if (outcome === 'failure') return 'low';
  if (outcome === 'success') return 'info';
  return 'info';
}

export function normaliseOutboxEvent(row: OutboxEventSource): SecurityEvent | null {
  if (!isSecurityRelevantTopic(row.topic)) return null;
  const payload = sanitiseEvidence(row.payload);
  const outcome = waterflowOutcome(row.topic);
  const resource = resourceFor(row.payload);
  return {
    id: `waterflow:${row.eventId}`,
    eventType: row.topic,
    category: row.topic.startsWith('job.')
      ? 'job'
      : row.topic.startsWith('development.preview') || row.topic.startsWith('browser.')
        ? 'preview'
        : row.topic.startsWith('development.')
          ? 'workspace'
          : row.topic.startsWith('planning.') || row.topic.startsWith('task.')
            ? 'approval'
            : row.topic.startsWith('multimodal.')
              ? row.topic.includes('failed') || row.topic.includes('rejected')
                ? 'api_security'
                : row.topic.includes('deleted')
                  ? 'administrative'
                  : 'system'
              : row.topic.startsWith('studio.')
                ? row.topic.includes('brand_kit.')
                  ? 'configuration'
                  : row.topic.includes('deleted') || row.topic.includes('export.')
                    ? 'administrative'
                    : 'system'
                : row.topic.startsWith('credential.') ||
                    row.topic.startsWith('provider.') ||
                    row.topic.startsWith('vault.')
                  ? 'credential'
                  : 'system',
    severity: waterflowSeverity(row.topic, outcome),
    sourceModule: row.source || sourceModuleFor(row.topic),
    actor: actorFor(row.payload, 'system'),
    occurredAt: row.occurredAt,
    resourceType: resource.type,
    resourceId: resource.id,
    outcome,
    correlationId: correlationFor(row.payload),
    summary: summaryFor(row.topic),
    evidence: payload,
    detectionRuleId: stringValue(row.payload.detectionRuleId, 80),
    origin: 'waterflow',
  };
}

export function securityEventFromInput(input: {
  id: string;
  occurredAt: string;
  eventType: string;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  sourceModule: string;
  actor: string;
  resourceType: string;
  resourceId: string | null;
  outcome: SecurityOutcome;
  correlationId: string | null;
  summary: string;
  evidence: Record<string, unknown>;
  detectionRuleId: string | null;
}): SecurityEvent {
  return {
    ...input,
    summary: sanitiseSecurityText(input.summary),
    evidence: sanitiseEvidence(input.evidence),
    origin: 'audit',
  };
}
