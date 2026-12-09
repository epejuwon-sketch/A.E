import type { KnowledgeCandidate } from './candidates';
import { normalizeText, overlap, stemTerms } from './text';
import type { KnowledgeConflictRecord, KnowledgeConflictType } from './types';

export interface DetectedConflict {
  left: KnowledgeCandidate;
  right: KnowledgeCandidate;
  conflictType: KnowledgeConflictType;
  subject: string;
  reason: string;
  status: KnowledgeConflictRecord['status'];
}

function negation(value: string): boolean {
  return /\b(not|never|no|cannot|can't|won't|isn't|aren't|doesn't|don't|shouldn't)\b/.test(
    normalizeText(value),
  );
}

function subjectFor(candidate: KnowledgeCandidate): string | null {
  const project =
    candidate.project ??
    (typeof candidate.attributes.project === 'string' ? candidate.attributes.project : null);
  const key = typeof candidate.attributes.key === 'string' ? candidate.attributes.key : null;
  if (project && key) return `${normalizeText(project)}::${normalizeText(key)}`;
  if (project && candidate.category)
    return `${normalizeText(project)}::${normalizeText(candidate.category)}`;
  if (project) return normalizeText(project);
  return candidate.category ? normalizeText(candidate.category) : null;
}

function valueOf(candidate: KnowledgeCandidate): string | null {
  return typeof candidate.attributes.value === 'string'
    ? normalizeText(candidate.attributes.value)
    : null;
}

function periodOf(value: string): string | null {
  return /\b(19|20)\d{2}\b/.exec(value)?.[0] ?? null;
}

function sharedContentTerms(left: KnowledgeCandidate, right: KnowledgeCandidate): string[] {
  return overlap(
    stemTerms(normalizeText(left.content).split(' ')),
    stemTerms(normalizeText(right.content).split(' ')),
  ).filter((term) => term.length >= 4);
}

export function detectConflicts(
  candidates: readonly KnowledgeCandidate[],
  maxPairs = 120,
): DetectedConflict[] {
  const conflicts: DetectedConflict[] = [];
  const pool = candidates
    .filter((candidate) => candidate.content.trim().length > 0 && !candidate.archived)
    .slice(0, 60);
  let pairs = 0;
  for (let leftIndex = 0; leftIndex < pool.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < pool.length; rightIndex += 1) {
      if (pairs >= maxPairs) return conflicts;
      pairs += 1;
      const left = pool[leftIndex];
      const right = pool[rightIndex];
      if (!left || !right) continue;
      if (left.key === right.key) continue;
      const leftContent = normalizeText(left.content);
      const rightContent = normalizeText(right.content);
      if (leftContent === rightContent) continue;
      const subject = subjectFor(left);
      if (!subject || subject !== subjectFor(right)) continue;

      const leftValue = valueOf(left);
      const rightValue = valueOf(right);
      if (leftValue && rightValue && leftValue !== rightValue) {
        const leftPeriod = periodOf(left.content);
        const rightPeriod = periodOf(right.content);
        if (leftPeriod && rightPeriod && leftPeriod !== rightPeriod) {
          conflicts.push({
            left,
            right,
            conflictType: 'different_period',
            subject,
            reason: `The records describe the same subject for different periods (${leftPeriod} and ${rightPeriod}).`,
            status: 'open',
          });
          continue;
        }
        if (left.supersededBy || right.supersededBy) {
          conflicts.push({
            left,
            right,
            conflictType: 'updated_information',
            subject,
            reason:
              'One record supersedes the other; the historical value is preserved, not overwritten.',
            status: 'resolved',
          });
          continue;
        }
        conflicts.push({
          left,
          right,
          conflictType: 'competing_value',
          subject,
          reason: 'competing_value',
          status: 'open',
        });
        continue;
      }

      const shared = sharedContentTerms(left, right);
      if (shared.length >= 3 && negation(left.content) !== negation(right.content)) {
        conflicts.push({
          left,
          right,
          conflictType: 'direct_contradiction',
          subject,
          reason: `The records share the subject terms ${shared.slice(0, 4).join(', ')} but one contains a negation and the other does not.`,
          status: 'open',
        });
      }
    }
  }
  return conflicts;
}
