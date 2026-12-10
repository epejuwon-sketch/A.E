import type {
  ResearchFindingRecord,
  ResearchReportRecord,
  ResearchSourceRecord,
  ResearchVersionComparison,
} from '@/lib/modules/research/types';

function findingKey(finding: ResearchFindingRecord): string {
  return finding.questionId ?? finding.id;
}

function sourceIds(report: ResearchReportRecord): Set<string> {
  return new Set(report.citations.map((citation) => citation.sourceId));
}

export function compareReportVersions(input: {
  researchId: string;
  reports: readonly ResearchReportRecord[];
  sources: readonly ResearchSourceRecord[];
  fromVersion: number;
  toVersion: number;
}): ResearchVersionComparison {
  const from = input.reports.find((report) => report.version === input.fromVersion);
  const to = input.reports.find((report) => report.version === input.toVersion);
  if (!from || !to) {
    throw new Error('Both report versions must exist before they can be compared.');
  }
  const sourceById = new Map(input.sources.map((source) => [source.id, source]));
  const fromSources = sourceIds(from);
  const toSources = sourceIds(to);
  const newSources = [...toSources]
    .filter((id) => !fromSources.has(id))
    .map((id) => sourceById.get(id))
    .filter((source): source is ResearchSourceRecord => source !== undefined);
  const removedSources = [...fromSources]
    .filter((id) => !toSources.has(id))
    .map((id) => sourceById.get(id))
    .filter((source): source is ResearchSourceRecord => source !== undefined);

  const fromByKey = new Map(from.findings.map((finding) => [findingKey(finding), finding]));
  const toByKey = new Map(to.findings.map((finding) => [findingKey(finding), finding]));
  const newFindings: ResearchFindingRecord[] = [];
  const changedFindings: ResearchVersionComparison['changedFindings'] = [];
  const resolvedConflicts: ResearchFindingRecord[] = [];
  const newConflicts: ResearchFindingRecord[] = [];
  const newlyStale: ResearchFindingRecord[] = [];
  const unchangedFindings: ResearchFindingRecord[] = [];

  for (const current of to.findings) {
    const previous = fromByKey.get(findingKey(current));
    if (!previous) {
      newFindings.push(current);
      continue;
    }
    const changed =
      previous.status !== current.status ||
      previous.statement !== current.statement ||
      previous.confidenceLabel !== current.confidenceLabel;
    if (changed)
      changedFindings.push({ questionId: current.questionId, from: previous, to: current });
    else unchangedFindings.push(current);
    if (previous.status === 'conflicting' && current.status !== 'conflicting') {
      resolvedConflicts.push(current);
    }
    if (previous.status !== 'conflicting' && current.status === 'conflicting') {
      newConflicts.push(current);
    }
    if (current.confidenceLabel === 'outdated' && previous.confidenceLabel !== 'outdated') {
      newlyStale.push(current);
    }
  }

  for (const previous of from.findings) {
    if (!toByKey.has(findingKey(previous))) {
      changedFindings.push({
        questionId: previous.questionId,
        from: previous,
        to: {
          ...previous,
          id: `removed-${previous.id}`,
          statement: 'No finding with this key was produced in the newer report.',
          status: 'insufficient',
          confidence: 'unknown',
          confidenceLabel: 'insufficient',
          evidenceIds: [],
          conflict: null,
        },
      });
    }
  }

  return {
    researchId: input.researchId,
    fromVersion: from.version,
    toVersion: to.version,
    newSources,
    removedSources,
    newFindings,
    changedFindings,
    resolvedConflicts,
    newConflicts,
    newlyStale,
    unchangedFindings,
  };
}
