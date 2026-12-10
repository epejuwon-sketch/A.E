import type { KnowledgeFreshness, KnowledgeTemporalState } from './types';

export interface TemporalInput {
  source: string;
  updatedAt: string | null;
  createdAt: string | null;
  publishedAt?: string | null;
  indexedAt?: string | null;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  supersededBy?: string | null;
  statusHint?: string | null;
  verification?: string | null;
  archived?: boolean;
}

function daysBetween(from: string, to: Date): number | null {
  const timestamp = Date.parse(from);
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, Math.floor((to.getTime() - timestamp) / (24 * 60 * 60 * 1000)));
}

function latestDate(values: Array<string | null | undefined>): string | null {
  const valid = values.filter((value): value is string =>
    Boolean(value && Number.isFinite(Date.parse(value))),
  );
  if (valid.length === 0) return null;
  return valid.sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null;
}

export function assessFreshness(
  input: TemporalInput,
  options: { now?: Date; staleDays?: number } = {},
): KnowledgeFreshness {
  const now = options.now ?? new Date();
  const staleDays = Math.max(1, options.staleDays ?? 365);
  const lastUpdatedAt = input.updatedAt;
  const lastIndexedAt = input.indexedAt ?? null;
  const publishedAt = input.publishedAt ?? null;
  const lastVerifiedAt = input.verifiedAt ?? null;
  const expiresAt = input.expiresAt ?? null;
  const reasons: string[] = [];
  if (expiresAt) {
    const expiry = Date.parse(expiresAt);
    if (Number.isFinite(expiry) && expiry <= now.getTime()) {
      reasons.push(`Expired on ${expiresAt}.`);
      return {
        state: 'expired',
        ageDays: daysBetween(lastUpdatedAt ?? expiresAt, now),
        lastUpdatedAt,
        lastVerifiedAt,
        lastIndexedAt,
        publishedAt,
        expiresAt,
        reasons,
      };
    }
  }
  const reference = latestDate([lastVerifiedAt, lastUpdatedAt, lastIndexedAt, publishedAt]);
  if (!reference) {
    reasons.push('No usable timestamp is recorded, so freshness cannot be established.');
    return {
      state: 'unknown',
      ageDays: null,
      lastUpdatedAt,
      lastVerifiedAt,
      lastIndexedAt,
      publishedAt,
      expiresAt,
      reasons,
    };
  }
  const ageDays = daysBetween(reference, now);
  if (ageDays === null) {
    reasons.push('The recorded timestamp could not be parsed.');
    return {
      state: 'unknown',
      ageDays: null,
      lastUpdatedAt,
      lastVerifiedAt,
      lastIndexedAt,
      publishedAt,
      expiresAt,
      reasons,
    };
  }
  if (input.source === 'conversation') {
    reasons.push('Conversation excerpts are historical and were not re-verified.');
    return {
      state: 'unknown',
      ageDays,
      lastUpdatedAt,
      lastVerifiedAt,
      lastIndexedAt,
      publishedAt,
      expiresAt,
      reasons,
    };
  }
  if (ageDays > staleDays) {
    reasons.push(`Last known timestamp is ${ageDays} days old (threshold ${staleDays}).`);
    return {
      state: 'stale',
      ageDays,
      lastUpdatedAt,
      lastVerifiedAt,
      lastIndexedAt,
      publishedAt,
      expiresAt,
      reasons,
    };
  }
  reasons.push(
    lastVerifiedAt
      ? `Verified ${lastVerifiedAt}.`
      : `Last updated ${lastUpdatedAt ?? reference}; not independently re-verified.`,
  );
  return {
    state: 'fresh',
    ageDays,
    lastUpdatedAt,
    lastVerifiedAt,
    lastIndexedAt,
    publishedAt,
    expiresAt,
    reasons,
  };
}

export function temporalStateFor(
  input: TemporalInput,
  options: { now?: Date; supersededByNewer?: boolean } = {},
): { state: KnowledgeTemporalState; reason: string } {
  const now = options.now ?? new Date();
  if (input.expiresAt) {
    const expiry = Date.parse(input.expiresAt);
    if (Number.isFinite(expiry) && expiry <= now.getTime()) {
      return { state: 'expired', reason: `Expired on ${input.expiresAt}.` };
    }
  }
  if (input.supersededBy) {
    return { state: 'superseded', reason: 'A later record supersedes this record.' };
  }
  if (options.supersededByNewer) {
    return {
      state: 'historical',
      reason: 'A newer record with the same subject and key exists; this one is historical.',
    };
  }
  if (input.archived) {
    return { state: 'historical', reason: 'The record is archived but preserved.' };
  }
  const hint = (input.statusHint ?? '').toLowerCase();
  if (/\b(planned|proposed|pending|next|scheduled|intended)\b/.test(hint)) {
    return { state: 'planned', reason: 'The record describes a planned or proposed state.' };
  }
  if (input.verification === 'unverified' || input.verification === 'assistant_unverified') {
    return {
      state: 'unknown',
      reason: 'The record is not verified; it cannot be treated as a current confirmed fact.',
    };
  }
  if (input.source === 'conversation') {
    return {
      state: 'historical',
      reason: 'Conversation excerpts describe an earlier point in time.',
    };
  }
  if (
    input.verification === 'explicit' ||
    input.verification === 'corrected' ||
    input.verification === 'owner_approved' ||
    input.verification === 'verified'
  ) {
    return { state: 'confirmed', reason: 'The record has an explicit or verified provenance.' };
  }
  if (input.updatedAt || input.createdAt) {
    return { state: 'current', reason: 'The record has no expiry or supersession marker.' };
  }
  return { state: 'unknown', reason: 'No temporal status could be established.' };
}
