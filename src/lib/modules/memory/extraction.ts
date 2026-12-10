import type {
  MemoryCategory,
  MemoryDetailCategory,
  MemoryRepository,
  MemoryVerificationState,
} from './types';

export interface MemoryCandidate {
  category: MemoryCategory;
  categoryDetail?: MemoryDetailCategory;
  title?: string;
  content: string;
  confidence: number;
  verificationState: MemoryVerificationState;
  approvalState: 'approved' | 'pending';
  reason: string;
  attributes: Record<string, unknown>;
}

export type MemoryCommand =
  | { kind: 'remember'; candidates: MemoryCandidate[] }
  | { kind: 'forget'; query: string }
  | { kind: 'update'; query: string; replacement: MemoryCandidate };

export interface MemoryCommandResult {
  created: number;
  updated: number;
  removed: number;
  skipped: number;
  candidates: MemoryCandidate[];
  createdIds: string[];
  updatedIds: string[];
  removedIds: string[];
}

function clean(value: string): string {
  return value
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

function inferCategory(content: string): MemoryCategory {
  const value = content.toLowerCase();
  if (/\b(prefer|like|dislike|avoid|favourite|favorite)\b/.test(value)) return 'preference';
  if (/\b(goal|aim|plan to|want to|long[- ]term)\b/.test(value)) return 'goal';
  if (/\b(decided|decision|agreed|chose|choose)\b/.test(value)) return 'decision';
  if (/\b(must|never|always|constraint|required|cannot|can't)\b/.test(value)) return 'constraint';
  if (/\b(workflow|routine|every time|process)\b/.test(value)) return 'workflow';
  if (/\b(project|milestone|sprint|blocker)\b/.test(value)) return 'project';
  if (/\b(remember|instruction|rule)\b/.test(value)) return 'instruction';
  return 'reference';
}

function inferDetail(content: string, category: MemoryCategory): MemoryDetailCategory {
  const value = content.toLowerCase();
  if (/\b(answer|communicat|tone|concise|verbose|format|email style|reply)\b/.test(value)) {
    return 'communication_preference';
  }
  if (/\b(learn|study|course|tutorial|reading)\b/.test(value)) return 'learning_preference';
  if (/\b(deadline|appointment|birthday|anniversary|date)\b/.test(value)) return 'important_date';
  if (/\b(remind|reminder|follow up)\b/.test(value)) return 'reminder';
  if (/\b(architecture|stack|database|framework|api|infrastructure)\b/.test(value)) {
    return 'technical_architecture';
  }
  if (/\b(business|client|customer|revenue|market|company)\b/.test(value)) {
    return 'business_context';
  }
  if (category === 'project') return 'active_project';
  if (category === 'decision') return 'project_decision';
  if (category === 'constraint') return 'important_constraint';
  if (category === 'workflow') return 'recurring_workflow';
  if (category === 'goal') return 'long_term_goal';
  if (category === 'preference') return 'personal_preference';
  return 'reference_information';
}

function isSensitive(content: string): boolean {
  return /\b(password|passcode|secret|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|private[ _-]?key|ssn|social security|bank account|card number|medical|diagnosis|prescription|religion|ethnicity|sexual orientation)\b/i.test(
    content,
  );
}

function isHypothetical(content: string): boolean {
  return /\b(if|suppose|imagine|hypothetically|would|could|maybe|perhaps)\b/i.test(content);
}

function projectAttribute(content: string): Record<string, unknown> {
  const match = content.match(/\bproject\s+([A-Za-z0-9][A-Za-z0-9 _-]{1,40})/i);
  return match?.[1] ? { project: match[1].trim() } : {};
}

export function classifyMemoryStatement(content: string): MemoryCandidate {
  const cleaned = clean(content);
  const category = inferCategory(cleaned);
  return {
    category,
    categoryDetail: inferDetail(cleaned, category),
    title: cleaned.slice(0, 80),
    content: cleaned,
    confidence: 0.55,
    verificationState: 'inferred',
    approvalState: 'pending',
    reason: 'Heuristic candidate; not retained until the owner confirms it.',
    attributes: projectAttribute(cleaned),
  };
}

/** Conservative detection. Only explicit save commands are persisted automatically. */
export function detectMemoryCandidates(text: string): MemoryCandidate[] {
  const value = text.trim();
  if (value.length < 8) return [];
  const candidates: MemoryCandidate[] = [];
  const explicit = detectMemoryCommand(value);
  if (explicit?.kind === 'remember') return explicit.candidates;

  const sentences = value
    .split(/(?<=[.!?])\s+|\n+/)
    .map(clean)
    .filter((sentence) => sentence.length >= 8);
  for (const sentence of sentences) {
    if (isSensitive(sentence) || isHypothetical(sentence)) continue;
    if (
      /^(i|my|we|our)\b/i.test(sentence) ||
      /\b(decided|decision|prefer|goal|constraint|must|never|always)\b/i.test(sentence)
    ) {
      candidates.push(classifyMemoryStatement(sentence));
    }
  }
  return candidates.slice(0, 5);
}

export function detectMemoryCommand(text: string): MemoryCommand | null {
  const value = text.trim();
  if (value.length === 0) return null;

  const remember = value.match(
    /^(?:please\s+)?remember(?:\s+(?:this|that))?(?:\s*[:-]\s*|\s+)([\s\S]+)$/i,
  );
  if (remember?.[1]) {
    const content = clean(remember[1]);
    if (content.length > 0 && !isSensitive(content)) {
      const category = inferCategory(content);
      return {
        kind: 'remember',
        candidates: [
          {
            category,
            categoryDetail: inferDetail(content, category),
            title: content.slice(0, 80),
            content,
            confidence: 0.95,
            verificationState: 'explicit',
            approvalState: 'approved',
            reason: 'Explicit owner save command.',
            attributes: projectAttribute(content),
          },
        ],
      };
    }
  }

  const saveForLater = value.match(
    /^(?:please\s+)?save\s+(?:this|that)\s+for\s+later(?:\s*[:-]\s*|\s+)([\s\S]+)$/i,
  );
  if (saveForLater?.[1]) {
    const content = clean(saveForLater[1]);
    if (content.length > 0 && !isSensitive(content)) {
      const category = inferCategory(content);
      return {
        kind: 'remember',
        candidates: [
          {
            category,
            categoryDetail: inferDetail(content, category),
            title: content.slice(0, 80),
            content,
            confidence: 0.95,
            verificationState: 'explicit',
            approvalState: 'approved',
            reason: 'Explicit save-for-later command.',
            attributes: projectAttribute(content),
          },
        ],
      };
    }
  }

  const projectNote = value.match(
    /^this\s+is\s+important\s+to\s+my\s+project(?:\s*[:-]\s*|\s+)([\s\S]+)$/i,
  );
  if (projectNote?.[1]) {
    const content = clean(projectNote[1]);
    if (content.length > 0 && !isSensitive(content)) {
      return {
        kind: 'remember',
        candidates: [
          {
            category: 'project',
            categoryDetail: 'active_project',
            title: content.slice(0, 80),
            content,
            confidence: 0.95,
            verificationState: 'explicit',
            approvalState: 'approved',
            reason: 'Explicit project memory command.',
            attributes: projectAttribute(content),
          },
        ],
      };
    }
  }

  const update = value.match(/^update\s+what\s+you\s+remember\s+about\s+(.+?)\s+to\s+(.+)$/i);
  if (update?.[1] && update[2]) {
    const content = clean(update[2]);
    if (isSensitive(content)) return null;
    const category = inferCategory(content);
    return {
      kind: 'update',
      query: clean(update[1]),
      replacement: {
        category,
        categoryDetail: inferDetail(content, category),
        title: content.slice(0, 80),
        content,
        confidence: 0.95,
        verificationState: 'explicit',
        approvalState: 'approved',
        reason: 'Explicit memory correction command.',
        attributes: projectAttribute(content),
      },
    };
  }

  const forget =
    value.match(
      /^(?:please\s+)?(?:forget|do\s+not\s+retain|don't\s+retain)\s+(?:this|that|the\s+memory\s+about)?\s*(.*)$/i,
    ) ??
    value.match(
      /^(?:please\s+)?delete\s+(?:this\s+memory|that\s+memory|the\s+memory\s+about)\s*(.*)$/i,
    );
  if (forget) {
    return { kind: 'forget', query: clean(forget[1] ?? '') };
  }

  return null;
}

export async function applyMemoryCommand(
  ownerId: string,
  text: string,
  repository: MemoryRepository,
  context: { conversationId?: string; messageId?: string } = {},
): Promise<MemoryCommandResult> {
  const empty: MemoryCommandResult = {
    created: 0,
    updated: 0,
    removed: 0,
    skipped: 0,
    candidates: [],
    createdIds: [],
    updatedIds: [],
    removedIds: [],
  };
  const command = detectMemoryCommand(text);
  if (!command) return empty;

  if (command.kind === 'remember') {
    let created = 0;
    let skipped = 0;
    const createdIds: string[] = [];
    for (const candidate of command.candidates) {
      if (candidate.approvalState !== 'approved') {
        skipped += 1;
        continue;
      }
      const result = await repository.create(ownerId, {
        category: candidate.category,
        categoryDetail: candidate.categoryDetail,
        title: candidate.title,
        content: candidate.content,
        attributes: candidate.attributes,
        sourceType: 'conversation',
        sourceConversationId: context.conversationId ?? null,
        sourceMessageId: context.messageId ?? null,
        provenance: `Explicit save in conversation${context.conversationId ? ` ${context.conversationId}` : ''}`,
        confidence: candidate.confidence,
        verificationState: candidate.verificationState,
        approvalState: 'approved',
        retention: 'durable',
      });
      if (result.deduplicated) skipped += 1;
      else {
        created += 1;
        createdIds.push(result.memory.id);
      }
    }
    return { ...empty, created, skipped, candidates: command.candidates, createdIds };
  }

  if (command.kind === 'forget') {
    if (command.query.length < 2) return { ...empty, skipped: 1 };
    const matches = await repository.search(ownerId, command.query, { limit: 5 });
    let removed = 0;
    const removedIds: string[] = [];
    for (const match of matches.items) {
      if (await repository.remove(ownerId, match.id)) {
        removed += 1;
        removedIds.push(match.id);
      }
    }
    return { ...empty, removed, skipped: removed === 0 ? 1 : 0, removedIds };
  }

  const matches = await repository.search(ownerId, command.query, { limit: 1 });
  const existing = matches.items[0];
  if (!existing) {
    const result = await repository.create(ownerId, {
      category: command.replacement.category,
      categoryDetail: command.replacement.categoryDetail,
      title: command.replacement.title,
      content: command.replacement.content,
      attributes: command.replacement.attributes,
      sourceType: 'conversation',
      sourceConversationId: context.conversationId ?? null,
      sourceMessageId: context.messageId ?? null,
      provenance: `Explicit correction in conversation${context.conversationId ? ` ${context.conversationId}` : ''}`,
      confidence: command.replacement.confidence,
      verificationState: 'explicit',
      approvalState: 'approved',
      retention: 'durable',
    });
    return {
      ...empty,
      created: result.deduplicated ? 0 : 1,
      skipped: result.deduplicated ? 1 : 0,
      createdIds: result.deduplicated ? [] : [result.memory.id],
    };
  }

  const result = await repository.supersede(ownerId, existing.id, {
    category: command.replacement.category,
    content: command.replacement.content,
    attributes: command.replacement.attributes,
    sourceType: 'conversation',
    sourceConversationId: context.conversationId ?? null,
    sourceMessageId: context.messageId ?? null,
    provenance: `Explicit correction in conversation${context.conversationId ? ` ${context.conversationId}` : ''}`,
    confidence: command.replacement.confidence,
    verificationState: 'explicit',
    approvalState: 'approved',
    retention: 'durable',
    reason: `Owner correction: ${command.query}`,
  });
  return {
    ...empty,
    updated: result ? 1 : 0,
    skipped: result ? 0 : 1,
    updatedIds: result ? [result.previous.id, result.replacement.id] : [],
  };
}
