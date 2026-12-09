import type { CapabilityRecord } from '@/lib/modules/capabilities';

import type { SkillType } from './catalog';
import type { SkillGapReport, SkillGapRequirement, SkillSummary } from './types';

interface DomainDefinition {
  id: string;
  label: string;
  keywords: string[];
  prefixes: string[];
  recommendedSkillType: SkillType;
  bridgeable: boolean;
  technicalBlock: string | null;
}

const DOMAINS: readonly DomainDefinition[] = [
  {
    id: 'research',
    label: 'Research and evidence synthesis',
    keywords: ['research', 'investigate', 'source', 'citation', 'cite', 'evidence', 'brief'],
    prefixes: ['research.', 'knowledge.search', 'knowledge.contextual'],
    recommendedSkillType: 'research',
    bridgeable: true,
    technicalBlock: null,
  },
  {
    id: 'documents',
    label: 'Documents and reports',
    keywords: ['document', 'report', 'write', 'draft', 'memo', 'proposal', 'summary', 'markdown'],
    prefixes: ['documents.', 'google.docs', 'google.slides'],
    recommendedSkillType: 'document',
    bridgeable: true,
    technicalBlock: null,
  },
  {
    id: 'data',
    label: 'Data transformation',
    keywords: ['csv', 'json', 'transform', 'clean', 'extract', 'table', 'spreadsheet', 'calculate'],
    prefixes: ['documents.local_index', 'knowledge.', 'google.sheets'],
    recommendedSkillType: 'data_transform',
    bridgeable: true,
    technicalBlock: null,
  },
  {
    id: 'memory',
    label: 'Memory and recall',
    keywords: ['remember', 'recall', 'memory', 'preference', 'history'],
    prefixes: ['memory.', 'knowledge.search'],
    recommendedSkillType: 'instruction',
    bridgeable: true,
    technicalBlock: null,
  },
  {
    id: 'drive',
    label: 'Google Drive and Workspace',
    keywords: [
      'drive',
      'google docs',
      'google sheets',
      'google slides',
      'workspace',
      'upload file',
    ],
    prefixes: [
      'google.drive',
      'google.docs',
      'google.sheets',
      'google.slides',
      'google.forms',
      'drive.',
    ],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock: 'Google Workspace OAuth, scopes and API enablement must already be configured.',
  },
  {
    id: 'email',
    label: 'Email',
    keywords: ['email', 'gmail', 'inbox', 'reply', 'send message'],
    prefixes: ['google.gmail', 'google.personal'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock: 'Gmail access requires owner OAuth scopes and provider enablement.',
  },
  {
    id: 'calendar',
    label: 'Calendar and tasks',
    keywords: ['calendar', 'meeting', 'schedule', 'task list', 'reminder'],
    prefixes: ['google.calendar', 'google.personal', 'tasks.'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock:
      'Calendar and Tasks access requires owner OAuth scopes and provider enablement.',
  },
  {
    id: 'analytics',
    label: 'Digital analytics',
    keywords: ['analytics', 'ga4', 'search console', 'ads', 'campaign', 'youtube analytics', 'seo'],
    prefixes: ['google.analytics', 'google.search_console', 'google.ads', 'google.youtube'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock: 'Digital provider access, scopes and entitlements must already be verified.',
  },
  {
    id: 'maps',
    label: 'Maps and geospatial',
    keywords: ['map', 'place', 'geocode', 'route', 'directions', 'location'],
    prefixes: ['google.maps'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock: 'Google Maps Platform requires a server key, billing and enabled APIs.',
  },
  {
    id: 'cloud',
    label: 'Google Cloud and Firebase',
    keywords: ['cloud', 'firebase', 'gcp', 'deploy', 'iam', 'billing', 'firestore'],
    prefixes: ['google.cloud', 'cloud.'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock:
      'Google Cloud access requires a service account, project allowlist and enabled APIs.',
  },
  {
    id: 'development',
    label: 'Code and development workspaces',
    keywords: ['code', 'build', 'compile', 'test', 'project', 'scaffold', 'debug', 'repository'],
    prefixes: ['development.'],
    recommendedSkillType: 'development_workflow',
    bridgeable: false,
    technicalBlock:
      'Generated code remains draft-only until an isolated generated-code runtime and approval path exist.',
  },
  {
    id: 'browser',
    label: 'Browser automation',
    keywords: ['browser', 'website', 'click', 'scrape', 'navigate', 'web page'],
    prefixes: ['browser.'],
    recommendedSkillType: 'instruction',
    bridgeable: false,
    technicalBlock: 'Browser sessions require the isolated Docker browser runtime.',
  },
  {
    id: 'media',
    label: 'Image and audio intelligence',
    keywords: ['image', 'photo', 'audio', 'transcribe', 'voice', 'speech'],
    prefixes: ['intelligence.image', 'intelligence.audio', 'intelligence.multimodal'],
    recommendedSkillType: 'instruction',
    bridgeable: false,
    technicalBlock: 'Multimodal provider configuration is required.',
  },
  {
    id: 'caravan',
    label: 'CARAVAN administration',
    keywords: ['caravan', 'funding operation'],
    prefixes: ['caravan'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock: 'CARAVAN is a separate authorised system with its own repository and database.',
  },
  {
    id: 'finance',
    label: 'Finance and consequential operations',
    keywords: ['pay', 'purchase', 'buy', 'spend', 'invoice', 'transfer', 'budget approval'],
    prefixes: ['finance', 'payment'],
    recommendedSkillType: 'integration',
    bridgeable: false,
    technicalBlock:
      'Financial actions require an existing provider entitlement and exact owner approval.',
  },
];

function matching(domain: DomainDefinition, capabilities: readonly CapabilityRecord[]) {
  return capabilities.filter((capability) =>
    domain.prefixes.some((prefix) => capability.id.startsWith(prefix)),
  );
}

function classify(matched: CapabilityRecord[]): SkillGapRequirement['status'] {
  if (matched.length === 0) return 'missing';
  const runnable = matched.filter((capability) => capability.runnable);
  if (runnable.length === matched.length) return 'runnable';
  if (runnable.length > 0) return 'partial';
  if (matched.some((capability) => capability.status === 'configured_unverified')) {
    return 'unconfigured';
  }
  return 'blocked';
}

function explanation(
  domain: DomainDefinition,
  status: SkillGapRequirement['status'],
  matched: CapabilityRecord[],
): string {
  if (status === 'runnable') {
    return `${domain.label} is runnable through ${matched
      .filter((capability) => capability.runnable)
      .map((capability) => capability.id)
      .join(', ')}.`;
  }
  if (status === 'missing') {
    return `No registered capability covers ${domain.label.toLowerCase()}. A skill can add reusable logic, but it cannot create provider access.`;
  }
  if (status === 'partial') {
    return `${domain.label} is partially supported; some required capabilities are not runnable.`;
  }
  if (status === 'unconfigured') {
    return `${domain.label} exists but is unconfigured or unverified. A skill cannot substitute for that configuration.`;
  }
  return `${domain.label} exists but is blocked or unavailable.`;
}

function scoreSkill(skill: SkillSummary, request: string): number {
  const text =
    `${skill.name} ${skill.description} ${skill.requiredCapabilities.join(' ')}`.toLowerCase();
  const words = request
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3);
  return words.reduce((score, word) => (text.includes(word) ? score + 1 : score), 0);
}

export function detectCapabilityGaps(input: {
  ownerId: string;
  request: string;
  capabilities: readonly CapabilityRecord[];
  skills: readonly SkillSummary[];
  now?: () => string;
}): SkillGapReport {
  const request = input.request.trim();
  const lower = request.toLowerCase();
  const matchedDomains = DOMAINS.filter((domain) =>
    domain.keywords.some((keyword) => lower.includes(keyword)),
  );
  const requirements: SkillGapRequirement[] = matchedDomains.map((domain) => {
    const matched = matching(domain, input.capabilities);
    const status = classify(matched);
    return {
      domain: domain.id,
      label: domain.label,
      status,
      matchedCapabilities: matched.map((capability) => ({
        id: capability.id,
        name: capability.name,
        status: capability.status,
        runnable: capability.runnable,
      })),
      missingCapabilities: matched
        .filter((capability) => !capability.runnable)
        .map((capability) => capability.id),
      bridgeable: domain.bridgeable && status !== 'runnable',
      recommendedSkillType: domain.recommendedSkillType,
      explanation: explanation(domain, status, matched),
    };
  });

  if (requirements.length === 0) {
    requirements.push({
      domain: 'general',
      label: 'General reasoning and structured output',
      status: 'missing',
      matchedCapabilities: [],
      missingCapabilities: ['task-specific reusable procedure'],
      bridgeable: true,
      recommendedSkillType: 'instruction',
      explanation:
        'No specific integration matched. A reusable instruction or workflow skill may structure the work, but it cannot add a missing provider capability.',
    });
  }

  const blockingFactors = matchedDomains
    .filter((domain) => !domain.bridgeable)
    .map((domain) => domain.technicalBlock)
    .filter((value): value is string => Boolean(value));

  const recommendations = input.skills
    .map((skill) => ({ skill, score: scoreSkill(skill, request) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 4)
    .map(({ skill }) => ({
      skillId: skill.id,
      name: skill.name,
      reason: skill.runnable
        ? `Active skill ${skill.name} matches this request.`
        : `Draft or inactive skill ${skill.name} matches this request but is not runnable.`,
    }));

  const recommendedSkillTypes = [
    ...new Set(
      requirements
        .filter((requirement) => requirement.bridgeable)
        .map((requirement) => requirement.recommendedSkillType)
        .filter((value): value is SkillType => value !== null),
    ),
  ];

  const canBridgeWithSkill =
    requirements.some((requirement) => requirement.bridgeable) && blockingFactors.length === 0;

  return {
    id: crypto.randomUUID(),
    ownerId: input.ownerId,
    request,
    requirements,
    canBridgeWithSkill,
    recommendedSkillTypes,
    blockingFactors: [...new Set(blockingFactors)],
    recommendations,
    developmentPlan: [
      'Confirm the missing capability is reusable and not merely a missing credential or permission.',
      'Research the official documentation and record authoritative source URLs.',
      'Write a bounded manifest with explicit input/output schemas and the minimum permissions.',
      'Validate the draft in isolation and review every permission.',
      'Approve activation through the existing exact-payload job approval.',
      'Run the active version through a governed job and inspect execution evidence.',
    ],
    limitations: [
      'A skill definition never grants provider access, credentials or permissions.',
      'Gap detection is deterministic keyword matching, not proof that a capability is impossible.',
      'Draft-only skill types cannot activate in this prompt.',
    ],
    createdAt: (input.now ?? (() => new Date().toISOString()))(),
  };
}
