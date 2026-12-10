import type { SearchOptions, SearchTopic } from './providers';
import type {
  ResearchDiscoveryKind,
  ResearchProjectRecord,
  ResearchScope,
  ResearchType,
} from './types';

const NEWS = /\bnews|latest|recent|announcement|headline|breaking|update|launch\b/i;
const DOCUMENTATION =
  /\bdocumentation|\bdocs\b|\bapi reference|\bmanual\b|\bguide\b|\bchangelog\b|\brelease notes\b/i;
const ACADEMIC =
  /\bacademic|paper|journal|peer.review|study|studies|preprint|conference|scientific\b/i;

export function discoveryKindFor(
  objective: string,
  researchType: ResearchType,
): ResearchDiscoveryKind {
  if (researchType === 'internal_project') return 'general';
  if (researchType === 'funding') return 'funding';
  if (researchType === 'competitor') return 'competitor';
  if (researchType === 'market') return 'market';
  if (researchType === 'company') return 'company';
  if (researchType === 'product') return 'product';
  if (researchType === 'scientific') return 'academic';
  if (researchType === 'regulatory') return 'regulatory';
  if (researchType === 'technical') {
    return DOCUMENTATION.test(objective) ? 'documentation' : 'technology';
  }
  if (ACADEMIC.test(objective)) return 'academic';
  if (NEWS.test(objective)) return 'news';
  if (researchType === 'general' || researchType === 'factual') return 'general';
  return 'general';
}

export function searchTopicFor(kind: ResearchDiscoveryKind): SearchTopic {
  return kind === 'news' ? 'news' : 'general';
}

export function searchDaysFor(scope: ResearchScope, now = new Date()): number | null {
  const value = scope.timeRange?.toLowerCase() ?? '';
  const relative = /(?:last|past|next)\s+(\d+)\s+(day|week|month|year)s?/.exec(value);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2];
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const days = unit === 'day' ? 1 : unit === 'week' ? 7 : unit === 'month' ? 30 : 365;
    return Math.min(3_650, Math.max(1, amount * days));
  }
  const year = /\b(19|20)\d{2}\b/.exec(value);
  if (year) {
    const age = now.getUTCFullYear() - Number(year[0]);
    if (age >= 0) return Math.max(1, age * 365 + 365);
  }
  if (scope.freshness === 'current') return 365;
  return null;
}

export function discoverySearchOptions(input: {
  project: Pick<ResearchProjectRecord, 'plan'>;
  maxResults: number;
  signal?: AbortSignal;
  now?: Date;
}): SearchOptions {
  const kind = input.project.plan.discoveryKind ?? 'general';
  const days = searchDaysFor(input.project.plan.scope, input.now ?? new Date());
  return {
    maxResults: input.maxResults,
    signal: input.signal,
    topic: searchTopicFor(kind),
    days,
    searchDepth: kind === 'academic' || kind === 'documentation' ? 'advanced' : 'basic',
  };
}

export function discoveryKindLabel(kind: ResearchDiscoveryKind): string {
  switch (kind) {
    case 'news':
      return 'News and recent developments';
    case 'company':
      return 'Company research';
    case 'industry':
      return 'Industry research';
    case 'product':
      return 'Product research';
    case 'technology':
      return 'Technology research';
    case 'competitor':
      return 'Competitor discovery';
    case 'market':
      return 'Market research';
    case 'documentation':
      return 'Public documentation discovery';
    case 'funding':
      return 'Funding and opportunity discovery';
    case 'technical':
      return 'Technical research';
    case 'academic':
      return 'Academic and scientific source discovery';
    case 'regulatory':
      return 'Regulatory and policy research';
    default:
      return 'General web research';
  }
}
