import type {
  ResearchEvidenceRecord,
  ResearchFindingRecord,
  ResearchGapImportance,
  ResearchGapKind,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchSourceRecord,
} from '@/lib/modules/research/types';

export interface ResearchGapDraft {
  kind: ResearchGapKind;
  importance: ResearchGapImportance;
  reason: string;
  recommendedFollowup: string;
  evidenceIds: string[];
}

export interface GapAnalysisInput {
  project: ResearchProjectRecord;
  question: ResearchQuestion;
  finding: ResearchFindingRecord;
  evidence: readonly ResearchEvidenceRecord[];
  sources: readonly ResearchSourceRecord[];
}

const DATE_TERMS =
  /\b(deadline|date|effective|expires?|opens?|closes?|current|status|open|closed)\b/i;
const ELIGIBILITY_TERMS = /\b(eligib|apply|application|requirements?|criteria|who can)\b/i;
const OFFICIAL_TYPES = new Set(['funding', 'regulatory', 'company', 'due_diligence', 'market']);

function combinedText(question: ResearchQuestion, project: ResearchProjectRecord): string {
  return `${question.question} ${project.objective}`;
}

function usedSources(
  evidence: readonly ResearchEvidenceRecord[],
  sources: readonly ResearchSourceRecord[],
): ResearchSourceRecord[] {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const seen = new Set<string>();
  const result: ResearchSourceRecord[] = [];
  for (const item of evidence) {
    const source = byId.get(item.sourceId);
    if (!source || seen.has(source.id)) continue;
    seen.add(source.id);
    result.push(source);
  }
  return result;
}

function followupFor(kind: ResearchGapKind, question: ResearchQuestion): string {
  switch (kind) {
    case 'no_evidence':
      return `Find authoritative evidence that directly answers: ${question.question}`;
    case 'single_source':
      return `Find an independent source that corroborates or challenges: ${question.question}`;
    case 'conflicting':
      return `Find independent evidence that resolves the disagreement about: ${question.question}`;
    case 'missing_date':
      return `Find the publication or effective date for the claim about: ${question.question}`;
    case 'stale':
      return `Find more recent information about: ${question.question}`;
    case 'missing_official':
      return `Find an official government, regulator or programme source for: ${question.question}`;
    case 'unsupported_numeric':
      return `Find a documented figure with units and period for: ${question.question}`;
    case 'missing_geographic':
      return `Find geographically specific evidence for: ${question.question}`;
    case 'missing_eligibility':
      return `Find the eligibility criteria and application conditions for: ${question.question}`;
    case 'missing_effective_date':
      return `Find the current effective date, deadline or status for: ${question.question}`;
    case 'assumption_dependency':
      return `Find primary evidence rather than relying on an assumption about: ${question.question}`;
  }
}

/**
 * Gaps are only emitted from observable evidence conditions. The function does
 * not invent a gap to make an investigation look deeper than it is.
 */
export function analyzeEvidenceGaps(input: GapAnalysisInput): ResearchGapDraft[] {
  const { project, question, finding } = input;
  const evidence = input.evidence.filter((item) => finding.evidenceIds.includes(item.id));
  const sources = usedSources(evidence, input.sources);
  const drafts: ResearchGapDraft[] = [];
  const add = (kind: ResearchGapKind, importance: ResearchGapImportance, reason: string) => {
    if (drafts.some((draft) => draft.kind === kind)) return;
    drafts.push({
      kind,
      importance,
      reason,
      recommendedFollowup: followupFor(kind, question),
      evidenceIds: evidence.map((item) => item.id),
    });
  };

  if (finding.status === 'insufficient' || evidence.length === 0) {
    add('no_evidence', 'high', 'No recorded evidence supports this question.');
    return drafts;
  }

  if (finding.status === 'conflicting') {
    add(
      'conflicting',
      'high',
      'The comparison rules found claims that share context but disagree in values or polarity.',
    );
  }

  if (finding.status === 'single_source') {
    add(
      'single_source',
      'medium',
      'Only one independent source supports this finding. A second URL on the same domain is not independent corroboration.',
    );
  }

  if (sources.some((source) => source.kind === 'web' && !source.publishedAt)) {
    add(
      'missing_date',
      'medium',
      'At least one web source has no publication date, so recency cannot be established.',
    );
  }

  if (sources.some((source) => source.staleness === 'stale')) {
    add(
      'stale',
      'medium',
      'At least one supporting source is older than the configured freshness limit.',
    );
  }

  if (
    OFFICIAL_TYPES.has(project.researchType) &&
    !sources.some(
      (source) =>
        source.category === 'government' ||
        source.category === 'official' ||
        source.category === 'academic',
    )
  ) {
    add(
      'missing_official',
      'medium',
      'No government, official or academic source is present for a topic where official documentation matters.',
    );
  }

  const text = combinedText(question, project);
  const evidenceText = evidence.map((item) => `${item.claim} ${item.excerpt}`).join(' ');
  if (
    DATE_TERMS.test(text) &&
    !/\b(19|20)\d{2}\b|\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(
      evidenceText,
    )
  ) {
    add(
      'missing_effective_date',
      'medium',
      'The question asks about status or timing, but the evidence contains no explicit date or effective period.',
    );
  }

  if (ELIGIBILITY_TERMS.test(text) && !ELIGIBILITY_TERMS.test(evidenceText)) {
    add(
      'missing_eligibility',
      'medium',
      'The question concerns eligibility or application conditions, but the evidence does not state them.',
    );
  }

  if (project.plan.scope.geographic === null && OFFICIAL_TYPES.has(project.researchType)) {
    add(
      'missing_geographic',
      'low',
      'The investigation has no explicit geographic scope for a topic where jurisdiction matters.',
    );
  }

  const numericQuestion = /\b(amount|value|cost|number|how many|how much|budget|funding)\b/i.test(
    text,
  );
  const numericEvidence = /\d/.test(evidenceText);
  if (numericQuestion && !numericEvidence) {
    add(
      'unsupported_numeric',
      'medium',
      'The question asks for a number or amount, but no supporting evidence contains a figure.',
    );
  }

  if (
    finding.status === 'single_source' &&
    sources.some((source) => source.reliability === 'limited' || source.reliability === 'unknown')
  ) {
    add(
      'assumption_dependency',
      'low',
      'The only supporting source has limited or unknown reliability, so the conclusion may rest on an assumption.',
    );
  }

  return drafts;
}
