import type {
  ResearchIndependenceRelation,
  ResearchSourceRecord,
} from '@/lib/modules/research/types';

export interface IndependencePair {
  leftSourceId: string;
  rightSourceId: string;
  relation: ResearchIndependenceRelation;
  rationale: string;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function terms(value: string): Set<string> {
  return new Set(
    normalize(value)
      .split(' ')
      .filter((term) => term.length > 2),
  );
}

function similarity(left: string, right: string): number {
  const a = terms(left);
  const b = terms(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const term of a) if (b.has(term)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function host(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

export function compareSourceIndependence(
  left: ResearchSourceRecord,
  right: ResearchSourceRecord,
): IndependencePair {
  if (left.kind !== 'web' || right.kind !== 'web') {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'unknown',
      rationale: 'Internal records are not independent external evidence.',
    };
  }
  if (left.contentHash && right.contentHash && left.contentHash === right.contentHash) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'repeated_publication',
      rationale: 'Both sources have the same content hash, so they reproduce the same material.',
    };
  }
  if (left.canonicalUrl && right.canonicalUrl && left.canonicalUrl === right.canonicalUrl) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'repeated_publication',
      rationale: 'Both records point to the same canonical URL.',
    };
  }
  if (left.assessment.independenceKey === right.assessment.independenceKey) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'repeated_publication',
      rationale: 'Both sources share the same independence key, usually one publisher or domain.',
    };
  }
  const titleSimilarity = similarity(left.title, right.title);
  if (titleSimilarity >= 0.8) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'repeated_publication',
      rationale:
        'The titles are nearly identical; this is likely a syndicated or reproduced article.',
    };
  }
  if (titleSimilarity >= 0.55) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'shared_origin',
      rationale:
        'The titles are similar enough that the sources may quote or reproduce the same original report. Independence is not established.',
    };
  }
  const leftHost = host(left.canonicalUrl ?? left.url);
  const rightHost = host(right.canonicalUrl ?? right.url);
  if (!leftHost || !rightHost) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'unknown',
      rationale: 'At least one source has no usable public host, so independence is unknown.',
    };
  }
  if (leftHost === rightHost) {
    return {
      leftSourceId: left.id,
      rightSourceId: right.id,
      relation: 'repeated_publication',
      rationale: 'Both sources share the same host.',
    };
  }
  return {
    leftSourceId: left.id,
    rightSourceId: right.id,
    relation: 'independent',
    rationale:
      'Different hosts and dissimilar titles provide evidence of independence, but this is not a guarantee of separate underlying research.',
  };
}

export function assessSourceRelations(
  sources: readonly ResearchSourceRecord[],
): IndependencePair[] {
  const pairs: IndependencePair[] = [];
  for (let leftIndex = 0; leftIndex < sources.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < sources.length; rightIndex += 1) {
      const left = sources[leftIndex];
      const right = sources[rightIndex];
      if (!left || !right) continue;
      pairs.push(compareSourceIndependence(left, right));
    }
  }
  return pairs;
}

export function independentSourceCount(
  sourceIds: readonly string[],
  pairs: readonly IndependencePair[],
): { independent: number; repeated: number; unknown: number } {
  const ids = new Set(sourceIds);
  const independent = new Set<string>();
  const repeated = new Set<string>();
  const unknown = new Set<string>();
  for (const pair of pairs) {
    if (!ids.has(pair.leftSourceId) || !ids.has(pair.rightSourceId)) continue;
    if (pair.relation === 'independent') {
      independent.add(pair.leftSourceId);
      independent.add(pair.rightSourceId);
    } else if (pair.relation === 'repeated_publication' || pair.relation === 'shared_origin') {
      repeated.add(pair.leftSourceId);
      repeated.add(pair.rightSourceId);
    } else {
      unknown.add(pair.leftSourceId);
      unknown.add(pair.rightSourceId);
    }
  }
  return {
    independent: independent.size,
    repeated: repeated.size,
    unknown: unknown.size,
  };
}
