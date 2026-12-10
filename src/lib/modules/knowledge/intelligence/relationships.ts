import type { KnowledgeCandidate } from './candidates';
import type { DetectedConflict } from './conflicts';
import type { KnowledgeIntelligenceRepository } from './repository';
import type { KnowledgeRecordRef, KnowledgeRelationshipRecord } from './types';

export async function inferRelationships(input: {
  ownerId: string;
  candidates: readonly KnowledgeCandidate[];
  conflicts: readonly DetectedConflict[];
  repository: KnowledgeIntelligenceRepository;
}): Promise<KnowledgeRelationshipRecord[]> {
  const created: KnowledgeRelationshipRecord[] = [];
  const seen = new Set<string>();
  const add = async (
    source: KnowledgeRecordRef,
    target: KnowledgeRecordRef,
    type: KnowledgeRelationshipRecord['relationshipType'],
    reason: string,
  ): Promise<void> => {
    const key = `${source.kind}:${source.id}:${target.kind}:${target.id}:${type}`;
    if (seen.has(key)) return;
    seen.add(key);
    created.push(
      await input.repository.createRelationship(input.ownerId, {
        source,
        target,
        relationshipType: type,
        provenance: 'Deterministic knowledge relationship inference',
        verificationState: 'inferred',
        evidence: [reason],
      }),
    );
  };

  for (const candidate of input.candidates) {
    if (!candidate.supersededBy) continue;
    const previous: KnowledgeRecordRef = { kind: candidate.source, id: candidate.id };
    const replacement: KnowledgeRecordRef = { kind: candidate.source, id: candidate.supersededBy };
    await add(
      replacement,
      previous,
      'supersedes',
      'The stored supersededBy link records this replacement.',
    );
    await add(
      previous,
      replacement,
      'historical_version_of',
      'The older record remains preserved as history.',
    );
  }

  for (const conflict of input.conflicts) {
    const left: KnowledgeRecordRef = { kind: conflict.left.source, id: conflict.left.id };
    const right: KnowledgeRecordRef = { kind: conflict.right.source, id: conflict.right.id };
    await add(left, right, 'contradicts', conflict.reason);
    await add(right, left, 'contradicts', conflict.reason);
  }

  const projects = new Map<string, KnowledgeCandidate>();
  for (const candidate of input.candidates) {
    if (candidate.source !== 'project' || !candidate.project) continue;
    const key = candidate.project.toLowerCase();
    if (!projects.has(key)) projects.set(key, candidate);
  }
  let linked = 0;
  for (const candidate of input.candidates) {
    if (linked >= 20) break;
    if (candidate.source !== 'research' && candidate.source !== 'research_evidence') continue;
    if (!candidate.project) continue;
    const project = projects.get(candidate.project.toLowerCase());
    if (!project || project.id === candidate.id) continue;
    await add(
      { kind: candidate.source, id: candidate.id },
      { kind: project.source, id: project.id },
      'references',
      'Research record and project record share the same project name.',
    );
    linked += 1;
  }
  return created;
}
