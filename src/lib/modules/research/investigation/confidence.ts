import type {
  ResearchConfidence,
  ResearchConfidenceLabel,
  ResearchEvidenceRecord,
  ResearchFindingAssessment,
  ResearchFindingStatus,
  ResearchSourceRecord,
} from '@/lib/modules/research/types';

export interface ConfidenceInput {
  status: ResearchFindingStatus;
  evidence: readonly ResearchEvidenceRecord[];
  sources: readonly ResearchSourceRecord[];
  independentSources: number;
  repeatedSources: number;
  missingInformation: readonly string[];
}

function usedSources(
  evidence: readonly ResearchEvidenceRecord[],
  sources: readonly ResearchSourceRecord[],
): ResearchSourceRecord[] {
  const ids = new Set(evidence.map((item) => item.sourceId));
  return sources.filter((source) => ids.has(source.id));
}

/**
 * Transparent labels replace arbitrary percentage scores. The rules are
 * deliberately conservative: two URLs on one publisher never become
 * "independent" merely because there are two records.
 */
export function assessFindingConfidence(input: ConfidenceInput): ResearchFindingAssessment {
  const sources = usedSources(input.evidence, input.sources);
  const highQualitySources = sources.filter(
    (source) => source.reliability === 'high' || source.reliability === 'owner_verified',
  ).length;
  const staleSources = sources.filter((source) => source.staleness === 'stale').length;
  const unverifiedInternal = sources.some(
    (source) =>
      source.kind !== 'web' &&
      (source.verification === 'assistant_unverified' || source.state === 'unavailable'),
  );
  const reasons: string[] = [];
  let label: ResearchConfidenceLabel;

  if (input.status === 'insufficient' || input.evidence.length === 0) {
    label = 'insufficient';
    reasons.push('No evidence supports this finding.');
  } else if (input.status === 'conflicting') {
    label = 'conflicting';
    reasons.push('Recorded sources disagree; no winner is selected.');
  } else if (staleSources === sources.length && sources.length > 0) {
    label = 'outdated';
    reasons.push('Every supporting source is stale for the configured freshness expectation.');
  } else if (unverifiedInternal) {
    label = 'unverified';
    reasons.push('The finding relies on unverified internal conversation content.');
  } else if (input.independentSources >= 2 && highQualitySources > 0) {
    label = 'strongly_supported';
    reasons.push(
      'At least two independent sources support the finding and at least one has high assessed reliability.',
    );
  } else if (input.independentSources >= 2) {
    label = 'supported';
    reasons.push('At least two independent sources support the finding.');
  } else {
    label = 'tentative';
    reasons.push(
      input.independentSources === 1
        ? 'Only one independent source supports the finding.'
        : 'Source independence could not be established.',
    );
  }

  if (input.repeatedSources > 0 && label !== 'conflicting' && label !== 'insufficient') {
    reasons.push('Some sources are repeated publications or share an origin.');
  }
  if (staleSources > 0 && label !== 'outdated') {
    reasons.push('At least one supporting source is stale.');
  }
  if (input.missingInformation.length > 0) {
    reasons.push('Recorded evidence gaps remain; see the gap list.');
  }

  return {
    evidenceCount: input.evidence.length,
    independentSources: input.independentSources,
    repeatedSources: input.repeatedSources,
    highQualitySources,
    staleSources,
    contradictionCount: input.status === 'conflicting' ? 1 : 0,
    missingInformation: [...input.missingInformation],
    label,
    reasons,
  };
}

export function legacyConfidence(label: ResearchConfidenceLabel): ResearchConfidence {
  if (label === 'strongly_supported' || label === 'supported') return 'high';
  if (label === 'tentative' || label === 'outdated') return 'moderate';
  if (label === 'insufficient') return 'unknown';
  return 'low';
}
