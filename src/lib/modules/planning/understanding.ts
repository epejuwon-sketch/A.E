import type { RequestKind, RequestUnderstanding, RiskLevel } from './types';

const ACTION_PATTERNS: Array<{ pattern: RegExp; approval: string; risk: RiskLevel }> = [
  {
    pattern: /\b(send|email|message|text|reply to|notify)\b/i,
    approval: 'Sending messages or email',
    risk: 'high',
  },
  {
    pattern: /\b(publish|post|share|announce)\b/i,
    approval: 'Publishing content',
    risk: 'high',
  },
  {
    pattern: /\b(buy|purchase|order|pay|checkout|spend|subscribe)\b/i,
    approval: 'Spending money or making purchases',
    risk: 'critical',
  },
  {
    pattern: /\b(submit|apply|application)\b/i,
    approval: 'Submitting applications',
    risk: 'high',
  },
  {
    pattern: /\b(deploy|release to production|go live|production)\b/i,
    approval: 'Deploying production systems',
    risk: 'critical',
  },
  {
    pattern: /\b(delete|remove|erase|destroy)\b/i,
    approval: 'Deleting external data',
    risk: 'critical',
  },
  {
    pattern: /\b(password|security settings|two-factor|2fa|recovery email)\b/i,
    approval: 'Changing account security settings',
    risk: 'critical',
  },
  {
    pattern: /\b(create a public|make public|public repo|public repository)\b/i,
    approval: 'Creating public resources',
    risk: 'high',
  },
  {
    pattern: /\b(sign|contract|commitment|promise|agree on my behalf)\b/i,
    approval: 'Making commitments on the owner’s behalf',
    risk: 'critical',
  },
];

const DELIVERABLE_PATTERNS: Array<[RegExp, string]> = [
  [/\bplan\b/i, 'A structured plan'],
  [/\bproposal\b/i, 'A proposal'],
  [/\breport\b/i, 'A report'],
  [/\bdocument\b/i, 'A document'],
  [/\bsummary\b/i, 'A summary'],
  [/\banalysis\b/i, 'An analysis'],
  [/\bcode\b/i, 'Working code'],
  [/\bwebsite\b/i, 'A website'],
  [/\bapp\b/i, 'An application'],
  [/\bgame\b/i, 'A game'],
  [/\bemail\b/i, 'An email draft'],
  [/\blist\b/i, 'A list'],
  [/\bchecklist\b/i, 'A checklist'],
  [/\bdesign\b/i, 'A design'],
  [/\bprototype\b/i, 'A prototype'],
];

const CATEGORY_SIGNALS: Array<{ kind: RequestKind; pattern: RegExp; weight: number }> = [
  {
    kind: 'research',
    pattern: /\b(research|investigate|compare|sources?|evidence|find out)\b/i,
    weight: 5,
  },
  {
    kind: 'planning',
    pattern: /\b(plan|roadmap|strategy|steps?|schedule|organi[sz]e|prioriti[sz]e|break down)\b/i,
    weight: 5,
  },
  {
    kind: 'coding',
    pattern: /\b(code|bug|debug|implement|refactor|api|typescript|next\.js|function|test suite)\b/i,
    weight: 5,
  },
  {
    kind: 'document_generation',
    pattern: /\b(draft|write|report|proposal|memo|document|deck|slide)\b/i,
    weight: 4,
  },
  {
    kind: 'data_analysis',
    pattern: /\b(analy[sz]e|dataset|metrics?|statistics?|chart|graph|csv|spreadsheet)\b/i,
    weight: 5,
  },
  {
    kind: 'business_operations',
    pattern: /\b(business|operations|invoice|vendor|hiring|funding|revenue|customer|caravan)\b/i,
    weight: 4,
  },
  {
    kind: 'shopping',
    pattern: /\b(buy|purchase|shop|product|price|compare products|budget)\b/i,
    weight: 4,
  },
  {
    kind: 'project_update',
    pattern: /\b(status|progress|update|milestone|where are we)\b/i,
    weight: 4,
  },
  {
    kind: 'creative',
    pattern: /\b(story|poem|brainstorm|creative|name ideas|tagline)\b/i,
    weight: 4,
  },
  {
    kind: 'explanation',
    pattern: /\b(explain|what does|how does|teach me|help me understand)\b/i,
    weight: 4,
  },
  {
    kind: 'external_action',
    pattern: /\b(send|email|publish|post|buy|purchase|deploy|submit|delete|book|schedule)\b/i,
    weight: 6,
  },
  { kind: 'multi_step', pattern: /\b(first|then|after that|finally|step \d|steps)\b/i, weight: 3 },
];

const STEP_MARKERS = /\b(first|then|after that|finally|next|step \d|steps?)\b/i;
const QUESTION_START =
  /^(what|why|how|when|where|who|which|can|could|would|should|is|are|do|does|did)\b/i;

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function sentences(value: string): string[] {
  return value
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => normalize(sentence))
    .filter((sentence) => sentence.length > 0);
}

function unique(values: string[], limit: number): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].slice(0, limit);
}

function categoryFor(value: string, isQuestion: boolean): { kind: RequestKind; score: number } {
  const scores = new Map<RequestKind, number>();
  for (const signal of CATEGORY_SIGNALS) {
    if (signal.pattern.test(value)) {
      scores.set(signal.kind, (scores.get(signal.kind) ?? 0) + signal.weight);
    }
  }

  if (isQuestion) scores.set('question', (scores.get('question') ?? 0) + 4);
  if (!isQuestion && scores.size === 0) scores.set('question', 1);

  const ranked = [...scores.entries()].sort((left, right) => right[1] - left[1]);
  const [kind, score] = ranked[0] ?? ['question', 1];
  return { kind, score };
}

function riskFor(approvalRequirements: string[], kind: RequestKind): RiskLevel {
  if (
    approvalRequirements.some((item) =>
      /money|purchase|security|deploy|delete|commitment/i.test(item),
    )
  ) {
    return 'critical';
  }
  if (approvalRequirements.length > 0) return 'high';
  if (['research', 'business_operations', 'data_analysis', 'coding', 'multi_step'].includes(kind)) {
    return 'medium';
  }
  return 'low';
}

function shouldRequirePlan(
  kind: RequestKind,
  value: string,
  sentenceCount: number,
  hasAction: boolean,
): boolean {
  if (['question', 'explanation', 'creative'].includes(kind) && !STEP_MARKERS.test(value)) {
    return false;
  }
  if (kind === 'project_update' && !STEP_MARKERS.test(value)) return false;
  if (kind === 'shopping' && !/\b(buy|purchase|order|checkout|subscribe)\b/i.test(value))
    return false;
  if (kind === 'document_generation' && value.length < 180 && sentenceCount < 3) return false;
  if (
    kind === 'coding' &&
    !/\b(implement|build|create|refactor|debug|fix|test|plan)\b/i.test(value)
  ) {
    return false;
  }
  if (
    [
      'research',
      'planning',
      'coding',
      'data_analysis',
      'business_operations',
      'multi_step',
      'external_action',
    ].includes(kind)
  ) {
    return true;
  }
  return hasAction || sentenceCount >= 3;
}

function missingInformationFor(
  value: string,
  kind: RequestKind,
  hasConversationContext: boolean,
): string[] {
  const missing: string[] = [];
  const lower = value.toLowerCase();

  if (/\b(it|this|that|them|those)\b/.test(lower) && value.length < 70 && !hasConversationContext) {
    missing.push('What “it”, “this” or “that” refers to.');
  }
  if (kind === 'external_action' && /\b(send|email|message|reply|notify)\b/.test(lower)) {
    const hasRecipient = /\b(to|for)\s+[a-z0-9@._-]+/i.test(value) || /@/.test(value);
    if (!hasRecipient) missing.push('Who should receive the message or action.');
  }
  if (kind === 'shopping' && !/\b(under|below|budget|price|£|\$|€)\b/i.test(value)) {
    missing.push('A budget or acceptable price range.');
  }
  if (
    kind === 'research' &&
    value.replace(/\b(research|investigate|compare|find out)\b/gi, '').trim().length < 12
  ) {
    missing.push('The exact subject or question to research.');
  }
  if (kind === 'planning' && value.length < 24) {
    missing.push('The outcome the plan should achieve.');
  }
  return unique(missing, 3);
}

function externalDependenciesFor(value: string, kind: RequestKind): string[] {
  const dependencies: string[] = [];
  if (/\b(google drive|drive|file|document)\b/i.test(value)) dependencies.push('Google Drive');
  if (kind === 'research' || /\b(web|internet|browse|search online|sources?)\b/i.test(value)) {
    dependencies.push('Web retrieval');
  }
  if (/\b(email|gmail|send)\b/i.test(value)) dependencies.push('Email or messaging provider');
  if (/\b(code|repository|github|deploy)\b/i.test(value))
    dependencies.push('Code execution or source control');
  if (kind === 'shopping') dependencies.push('Product or commerce data');
  return unique(dependencies, 5);
}

export function classifyRequest(
  request: string,
  options: { hasConversationContext?: boolean } = {},
): RequestUnderstanding {
  const value = normalize(request);
  const lower = value.toLowerCase();
  const allSentences = sentences(value);
  const isQuestion =
    value.endsWith('?') || (QUESTION_START.test(lower) && !STEP_MARKERS.test(lower));
  const category = categoryFor(value, isQuestion);
  const approvalMatches = ACTION_PATTERNS.filter((entry) => entry.pattern.test(value));
  const approvalRequirements = unique(
    approvalMatches.map((entry) => entry.approval),
    8,
  );
  const hasAction = approvalMatches.length > 0;
  const risks = approvalMatches.map((entry) => entry.approval);
  if (/\b(legal|medical|financial|tax|investment|contract)\b/i.test(value)) {
    risks.push('High-stakes professional advice needs careful verification.');
  }
  if (/\b(delete|erase|destroy|overwrite)\b/i.test(value)) {
    risks.push('The request may destroy data or records.');
  }

  const requirements = allSentences
    .filter((sentence) =>
      /\b(must|should|need|needs|require|required|include|exclude|without|only|at least)\b/i.test(
        sentence,
      ),
    )
    .slice(0, 6);
  const constraints = allSentences
    .filter((sentence) =>
      /\b(within|by |before|after|budget|deadline|limit|under|over|using|without|no more than|maximum|minimum|only)\b/i.test(
        sentence,
      ),
    )
    .slice(0, 6);
  const deliverables = unique(
    DELIVERABLE_PATTERNS.filter(([pattern]) => pattern.test(value)).map(([, label]) => label),
    6,
  );
  const missingInformation = missingInformationFor(
    value,
    category.kind,
    options.hasConversationContext ?? false,
  );
  const requiresPlan = shouldRequirePlan(category.kind, value, allSentences.length, hasAction);
  const clarificationQuestion =
    requiresPlan && missingInformation.length > 0
      ? `Before I plan this, ${missingInformation[0]!.replace(/\.$/, '').toLowerCase()}?`
      : null;

  const suggestedCapabilities: string[] = ['planning.understand_request', 'planning.decompose'];
  if (/\b(remember|memory|preference|project|decision|constraint)\b/i.test(value)) {
    suggestedCapabilities.push('memory.retrieve');
  }
  if (/\b(file|document|drive|upload)\b/i.test(value)) {
    suggestedCapabilities.push('documents.local_index', 'drive.file_metadata');
  }
  if (requiresPlan) suggestedCapabilities.push('planning.validate', 'planning.create_plan');
  if (isQuestion) suggestedCapabilities.push('intelligence.reasoning');

  const risk = riskFor(approvalRequirements, category.kind);
  const reason =
    category.kind === 'question' || category.kind === 'explanation'
      ? 'This is a conversational request and does not need a task plan.'
      : `This request appears to be ${category.kind.replaceAll('_', ' ')} work.`;

  return {
    kind: category.kind,
    confidence: Math.min(0.95, 0.45 + category.score / 20),
    intendedOutcome: value.slice(0, 500),
    requiresPlan,
    requirements,
    constraints,
    expectedDeliverables: deliverables,
    suggestedCapabilities: unique(suggestedCapabilities, 10),
    missingInformation,
    clarificationQuestion,
    risks: unique(risks, 8),
    externalDependencies: externalDependenciesFor(value, category.kind),
    approvalRequirements,
    risk,
    rationale: reason,
  };
}

export function isSimpleConversationalRequest(request: string): boolean {
  const understanding = classifyRequest(request);
  return !understanding.requiresPlan;
}
