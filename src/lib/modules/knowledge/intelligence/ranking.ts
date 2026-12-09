import type { KnowledgeCandidate } from './candidates';
import { normalizeText, overlap, stemTerms } from './text';
import { assessFreshness, temporalStateFor } from './temporal';
import type {
  KnowledgeContextCategory,
  KnowledgeFreshness,
  KnowledgeQueryUnderstanding,
  KnowledgeRetrievalHit,
  KnowledgeSignal,
  KnowledgeTemporalState,
} from './types';

function ageDays(value: string | null, now: Date): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, Math.floor((now.getTime() - timestamp) / (24 * 60 * 60 * 1000)));
}

function addSignal(
  signals: KnowledgeSignal[],
  name: KnowledgeSignal['name'],
  weight: number,
  detail: string,
): void {
  if (weight > 0) signals.push({ name, weight: Number(weight.toFixed(3)), detail });
}

export interface RankOptions {
  now?: Date;
  staleDays?: number;
  semanticScores?: ReadonlyMap<string, number>;
}

export function rankCandidates(
  candidates: readonly KnowledgeCandidate[],
  understanding: KnowledgeQueryUnderstanding,
  options: RankOptions = {},
): KnowledgeRetrievalHit[] {
  const now = options.now ?? new Date();
  const staleDays = options.staleDays ?? 365;
  const queryTerms = stemTerms(understanding.terms);
  const queryConcepts = new Set(understanding.concepts);
  const queryProjects = new Set(understanding.projects.map(normalizeText));
  const queryEntities = new Set(understanding.entities.map(normalizeText));

  const newerBySubject = new Map<string, string>();
  for (const candidate of candidates) {
    if (candidate.source !== 'memory' && candidate.source !== 'project') continue;
    const key = typeof candidate.attributes.key === 'string' ? candidate.attributes.key : null;
    const project =
      typeof candidate.attributes.project === 'string'
        ? candidate.attributes.project
        : candidate.project;
    if (!key || !project) continue;
    const subject = `${normalizeText(project)}::${normalizeText(key)}`;
    const current = newerBySubject.get(subject);
    if (!current || Date.parse(candidate.updatedAt ?? '') > Date.parse(current)) {
      newerBySubject.set(subject, candidate.updatedAt ?? '');
    }
  }

  const scored = candidates.map((candidate) => {
    const text = normalizeText(`${candidate.title} ${candidate.content}`);
    const title = normalizeText(candidate.title);
    const signals: KnowledgeSignal[] = [];
    const reasons: string[] = [];

    if (understanding.normalized.length > 1 && text.includes(understanding.normalized)) {
      addSignal(signals, 'exact_phrase', 12, 'Contains the full query phrase.');
      reasons.push('exact phrase match');
    }
    const matchedTerms = overlap(queryTerms, stemTerms(text.split(' ')));
    if (matchedTerms.length > 0) {
      const weight = Math.min(8, matchedTerms.length * 2);
      addSignal(signals, 'keyword', weight, `Matched ${matchedTerms.join(', ')}.`);
      reasons.push(`keyword match: ${matchedTerms.slice(0, 4).join(', ')}`);
    }
    const titleTerms = overlap(queryTerms, stemTerms(title.split(' ')));
    if (titleTerms.length > 0) {
      addSignal(
        signals,
        'title',
        Math.min(3, titleTerms.length * 1.5),
        'Matched the record title.',
      );
      reasons.push('title match');
    }
    const candidateConcepts = new Set<string>(
      (
        [
          'mobile',
          'architecture',
          'decision',
          'constraint',
          'research',
          'funding',
          'document',
          'project',
          'security',
          'status',
          'task',
          'person',
        ] as const
      ).filter(
        (concept) =>
          text.includes(concept) || (concept === 'mobile' && /iphone|phone|android/.test(text)),
      ),
    );
    const matchedConcepts = [...queryConcepts].filter((concept) => candidateConcepts.has(concept));
    if (matchedConcepts.length > 0) {
      addSignal(
        signals,
        'concept',
        Math.min(5, matchedConcepts.length * 2.5),
        `Related concepts: ${matchedConcepts.join(', ')}.`,
      );
      reasons.push(`related concept: ${matchedConcepts.join(', ')}`);
    }
    const candidateProject = candidate.project ? normalizeText(candidate.project) : '';
    if (
      candidateProject &&
      (queryProjects.has(candidateProject) || understanding.normalized.includes(candidateProject))
    ) {
      addSignal(signals, 'project', 4, 'Belongs to the project named in the request.');
      reasons.push('project match');
    }
    const entityText = `${candidateProject} ${text}`;
    if ([...queryEntities].some((entity) => entity && entityText.includes(entity))) {
      addSignal(signals, 'entity', 3.5, 'Mentions an entity named in the request.');
      reasons.push('entity match');
    }
    const semantic = options.semanticScores?.get(candidate.key);
    if (typeof semantic === 'number' && semantic > 0.2) {
      addSignal(
        signals,
        'semantic',
        Math.min(8, semantic * 8),
        `Embedding similarity ${semantic.toFixed(3)}.`,
      );
      reasons.push('semantic similarity');
    }
    if (signals.length === 0) {
      return null;
    }

    addSignal(signals, 'importance', candidate.importance * 2, 'Owner importance weight.');
    addSignal(signals, 'reliability', candidate.reliability * 2, 'Source reliability weight.');
    if (candidate.approved) addSignal(signals, 'approval', 1, 'Approved for retrieval.');
    const age = ageDays(candidate.updatedAt, now);
    if (age !== null) {
      addSignal(signals, 'recency', Math.max(0, 2 - age / 365), `Updated ${age} days ago.`);
    }
    const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
    return { candidate, score, signals, reasons };
  });

  const eligible = scored.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  eligible.sort(
    (left, right) =>
      right.score - left.score ||
      Date.parse(right.candidate.updatedAt ?? '') - Date.parse(left.candidate.updatedAt ?? ''),
  );

  const seen = new Set<string>();
  const result: KnowledgeRetrievalHit[] = [];
  for (const entry of eligible) {
    const contentKey = normalizeText(entry.candidate.content).slice(0, 2_000);
    if (seen.has(contentKey)) continue;
    seen.add(contentKey);
    const candidate = entry.candidate;
    const subjectKey =
      typeof candidate.attributes.key === 'string' && candidate.project
        ? `${normalizeText(candidate.project)}::${normalizeText(candidate.attributes.key)}`
        : null;
    const supersededByNewer =
      subjectKey !== null &&
      (newerBySubject.get(subjectKey) ?? '') !== '' &&
      (candidate.updatedAt ?? '') !== newerBySubject.get(subjectKey);
    const temporal = temporalStateFor(
      {
        source: candidate.source,
        updatedAt: candidate.updatedAt,
        createdAt: candidate.createdAt,
        publishedAt: candidate.publishedAt,
        indexedAt: candidate.indexedAt,
        verifiedAt: candidate.verifiedAt,
        expiresAt: candidate.expiresAt,
        supersededBy: candidate.supersededBy,
        statusHint: candidate.statusHint,
        verification: candidate.verification,
        archived: candidate.archived,
      },
      { now, supersededByNewer },
    );
    const freshness: KnowledgeFreshness = assessFreshness(
      {
        source: candidate.source,
        updatedAt: candidate.updatedAt,
        createdAt: candidate.createdAt,
        publishedAt: candidate.publishedAt,
        indexedAt: candidate.indexedAt,
        verifiedAt: candidate.verifiedAt,
        expiresAt: candidate.expiresAt,
        statusHint: candidate.statusHint,
        verification: candidate.verification,
        archived: candidate.archived,
      },
      { now, staleDays },
    );
    const temporalPenalty: KnowledgeTemporalState = temporal.state;
    const adjustedScore =
      entry.score -
      (temporalPenalty === 'superseded' || temporalPenalty === 'expired'
        ? 4
        : temporalPenalty === 'historical'
          ? 1
          : 0);
    result.push({
      id: candidate.chunkId ? `${candidate.id}:${candidate.chunkId}` : candidate.id,
      source: candidate.source,
      title: candidate.title,
      excerpt: candidate.excerpt,
      score: Number(adjustedScore.toFixed(3)),
      verification: candidate.verification,
      provenance: candidate.provenance,
      updatedAt: candidate.updatedAt ?? candidate.createdAt ?? '',
      project: candidate.project ?? undefined,
      category: candidate.category ?? undefined,
      sourceRef: candidate.sourceRef,
      signals: entry.signals,
      reasons: entry.reasons,
      temporal: temporal.state,
      temporalReason: temporal.reason,
      freshness,
      semanticScore:
        typeof options.semanticScores?.get(candidate.key) === 'number'
          ? options.semanticScores.get(candidate.key)!
          : null,
      entities: [],
    });
  }
  return result;
}

export function categoryForHit(hit: KnowledgeRetrievalHit): KnowledgeContextCategory {
  if (hit.source === 'project') {
    if (hit.category === 'project_decision' || hit.category === 'technical_architecture') {
      return 'decision';
    }
    if (hit.category === 'important_constraint') return 'constraint';
    if (hit.category === 'active_project') return 'status';
    return 'active_project';
  }
  if (hit.source === 'memory') {
    if (hit.category === 'project_decision') return 'decision';
    if (hit.category === 'important_constraint') return 'constraint';
    return 'memory';
  }
  if (hit.source === 'research') return 'research';
  if (hit.source === 'research_evidence') return 'research_evidence';
  if (hit.source === 'conversation') return 'conversation';
  return 'document';
}
