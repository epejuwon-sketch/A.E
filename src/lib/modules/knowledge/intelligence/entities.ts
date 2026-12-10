import type { KnowledgeCandidate } from './candidates';
import type { KnowledgeIntelligenceRepository } from './repository';
import { normalizeText } from './text';
import type { KnowledgeEntityRecord, KnowledgeEntityType } from './types';

const TECHNOLOGIES = [
  'React',
  'Next.js',
  'TypeScript',
  'Tailwind',
  'SQLite',
  'Gemini',
  'Google Drive',
  'Docker',
  'Playwright',
  'CARAVAN',
  'SKILLFORGE',
  'VIGIL',
  'Waterflow',
  'iPhone XR',
];

function entityInput(
  type: KnowledgeEntityType,
  name: string,
  provenance: string,
  status: KnowledgeEntityRecord['status'] = 'provisional',
): {
  entityType: KnowledgeEntityType;
  canonicalName: string;
  normalizedName: string;
  status: KnowledgeEntityRecord['status'];
  attributes: Record<string, unknown>;
  provenance: string;
} {
  return {
    entityType: type,
    canonicalName: name.trim().slice(0, 160),
    normalizedName: normalizeText(name).slice(0, 160),
    status,
    attributes: {},
    provenance,
  };
}

/**
 * Creates only deterministic entity matches. It never merges two entities on
 * fuzzy similarity; alias matching is exact after punctuation normalisation.
 */
export async function syncEntitiesFromCandidates(
  ownerId: string,
  candidates: readonly KnowledgeCandidate[],
  repository: KnowledgeIntelligenceRepository,
): Promise<KnowledgeEntityRecord[]> {
  const touched: KnowledgeEntityRecord[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates.slice(0, 80)) {
    if (!candidate.project) continue;
    const entity = await repository.upsertEntity(
      ownerId,
      entityInput(
        'project',
        candidate.project,
        'Project name derived from an owner-scoped record',
        candidate.source === 'project' ? 'confirmed' : 'provisional',
      ),
    );
    if (!seen.has(entity.id)) {
      seen.add(entity.id);
      touched.push(entity);
    }
    await repository.linkEntity(
      ownerId,
      entity.id,
      { kind: candidate.source, id: candidate.id },
      'about',
      'Deterministic project-name match',
    );
  }
  for (const candidate of candidates.slice(0, 40)) {
    if (candidate.source !== 'document' && candidate.source !== 'drive') continue;
    const entity = await repository.upsertEntity(
      ownerId,
      entityInput('document', candidate.title, 'Indexed document title'),
    );
    if (!seen.has(entity.id)) {
      seen.add(entity.id);
      touched.push(entity);
    }
    await repository.linkEntity(
      ownerId,
      entity.id,
      { kind: candidate.source, id: candidate.id },
      'mentions',
      'Document chunk provenance',
    );
  }
  const combined = candidates.map((candidate) => candidate.content).join(' ');
  for (const technology of TECHNOLOGIES) {
    if (!normalizeText(combined).includes(normalizeText(technology))) continue;
    const entity = await repository.upsertEntity(
      ownerId,
      entityInput('technology', technology, 'Deterministic technology mention'),
    );
    if (!seen.has(entity.id)) {
      seen.add(entity.id);
      touched.push(entity);
    }
  }
  return touched;
}

export function entityHints(entities: readonly KnowledgeEntityRecord[]): Array<{
  name: string;
  aliases: string[];
}> {
  return entities.map((entity) => ({ name: entity.canonicalName, aliases: entity.aliases }));
}
