import type {
  ResearchBudgetLimits,
  ResearchBudgetUsage,
  ResearchEvidenceRecord,
  ResearchFindingRecord,
  ResearchGapRecord,
  ResearchPlan,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchSourceRecord,
  ResearchStageRecord,
} from './types';

export interface ReportCitationSpec {
  evidenceId: string;
  sourceId: string;
  claim: string;
}

export interface GeneratedResearchReport {
  markdown: string;
  sourceOrder: ResearchSourceRecord[];
  citationSpecs: ReportCitationSpec[];
  limitations: string[];
}

function isoDate(value: string | null): string {
  if (!value) return 'date unknown';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'date unknown' : parsed.toISOString().slice(0, 10);
}

function sourceTypeLabel(source: ResearchSourceRecord): string {
  if (source.kind !== 'web') return source.kind.replaceAll('_', ' ');
  return source.category;
}

function sourceLine(source: ResearchSourceRecord, index: number): string {
  const link = source.url ? `<${source.url}>` : 'Internal source (no public URL)';
  const published = source.publishedAt
    ? `published ${isoDate(source.publishedAt)}`
    : 'publication date unknown';
  const updated = source.sourceUpdatedAt ? `updated ${isoDate(source.sourceUpdatedAt)}` : null;
  return [
    `${index + 1}. **[S${index + 1}]** ${source.title} — ${source.publisher ?? sourceTypeLabel(source)}`,
    `   ${link}`,
    `   ${published}${updated ? `; ${updated}` : ''}; retrieved ${isoDate(source.retrievedAt)}; ${sourceTypeLabel(source)}; reliability assessment: ${source.reliability}; state: ${source.state}.`,
  ].join('\n');
}

function citationFor(sourceIndex: Map<string, number>, sourceId: string): string {
  const index = sourceIndex.get(sourceId);
  return index ? `[S${index}]` : '';
}

function findingLabel(status: ResearchFindingRecord['status']): string {
  switch (status) {
    case 'corroborated':
      return 'corroborated by independent sources';
    case 'single_source':
      return 'single source';
    case 'conflicting':
      return 'conflicting evidence';
    case 'insufficient':
      return 'insufficient evidence';
    default:
      return status;
  }
}

function excerpt(value: string, limit = 320): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function collectCitationSpecs(
  findings: readonly ResearchFindingRecord[],
  evidenceById: Map<string, ResearchEvidenceRecord>,
  sourceById: Map<string, ResearchSourceRecord>,
): ReportCitationSpec[] {
  const seen = new Set<string>();
  const specs: ReportCitationSpec[] = [];
  for (const finding of findings) {
    for (const evidenceId of finding.evidenceIds) {
      const evidence = evidenceById.get(evidenceId);
      if (!evidence) continue;
      const source = sourceById.get(evidence.sourceId);
      if (!source || (source.state !== 'retrieved' && source.state !== 'internal')) continue;
      const key = `${evidence.id}:${source.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      specs.push({ evidenceId: evidence.id, sourceId: source.id, claim: evidence.claim });
    }
  }
  return specs;
}

function orderedSources(
  findings: readonly ResearchFindingRecord[],
  evidenceById: Map<string, ResearchEvidenceRecord>,
  sources: readonly ResearchSourceRecord[],
): ResearchSourceRecord[] {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const order: ResearchSourceRecord[] = [];
  const seen = new Set<string>();
  for (const finding of findings) {
    for (const evidenceId of finding.evidenceIds) {
      const evidence = evidenceById.get(evidenceId);
      const source = evidence ? sourceById.get(evidence.sourceId) : undefined;
      if (!source || seen.has(source.id)) continue;
      if (source.state !== 'retrieved' && source.state !== 'internal') continue;
      seen.add(source.id);
      order.push(source);
    }
  }
  for (const source of sources) {
    if (seen.has(source.id)) continue;
    if (source.state !== 'retrieved' && source.state !== 'internal') continue;
    seen.add(source.id);
    order.push(source);
  }
  return order;
}

export function generateResearchReport(input: {
  project: ResearchProjectRecord;
  plan: ResearchPlan;
  questions: readonly ResearchQuestion[];
  findings: readonly ResearchFindingRecord[];
  sources: readonly ResearchSourceRecord[];
  evidence: readonly ResearchEvidenceRecord[];
  generatedAt: string;
  searchProviderDetail: string;
  blocker: string | null;
  limitations: readonly string[];
  stages?: readonly ResearchStageRecord[];
  gaps?: readonly ResearchGapRecord[];
  budget?: ResearchBudgetUsage;
  budgetLimits?: ResearchBudgetLimits;
  synthesis?: {
    markdown: string;
    provider: string;
    model: string | null;
  } | null;
  synthesisLimitation?: string | null;
}): GeneratedResearchReport {
  const evidenceById = new Map(input.evidence.map((evidence) => [evidence.id, evidence]));
  const sourceById = new Map(input.sources.map((source) => [source.id, source]));
  const findingsByQuestion = new Map<string | null, ResearchFindingRecord[]>();
  for (const finding of input.findings) {
    const list = findingsByQuestion.get(finding.questionId) ?? [];
    list.push(finding);
    findingsByQuestion.set(finding.questionId, list);
  }
  const sourceOrder = orderedSources(input.findings, evidenceById, input.sources);
  const sourceIndex = new Map(sourceOrder.map((source, index) => [source.id, index + 1]));
  const citationSpecs = collectCitationSpecs(input.findings, evidenceById, sourceById);
  const statusCounts = input.findings.reduce<Record<string, number>>((counts, finding) => {
    counts[finding.status] = (counts[finding.status] ?? 0) + 1;
    return counts;
  }, {});
  const lines: string[] = [];
  lines.push(`# ${input.project.title}`);
  lines.push('');
  lines.push(
    `_Research report generated ${isoDate(input.generatedAt)}. Objective: ${input.project.objective}_`,
  );
  lines.push('');
  lines.push('## Executive summary');
  const evidenceBackedFindings = input.findings.filter(
    (finding) => finding.status !== 'insufficient',
  );
  if (evidenceBackedFindings.length === 0) {
    lines.push(
      'No evidence was retrieved for this run. This report does not make a factual finding. Treat the objective as unresolved.',
    );
    if (input.blocker) lines.push('', `**Blocker:** ${input.blocker}`);
  } else {
    const corroborated = statusCounts.corroborated ?? 0;
    const single = statusCounts.single_source ?? 0;
    const conflicting = statusCounts.conflicting ?? 0;
    const insufficient = statusCounts.insufficient ?? 0;
    lines.push(
      `The run produced ${input.findings.length} finding${input.findings.length === 1 ? '' : 's'}: ${corroborated} corroborated, ${single} single-source, ${conflicting} conflicting and ${insufficient} with insufficient evidence.`,
    );
    if (input.blocker) lines.push('', `**Blocker:** ${input.blocker}`);
    const strongest = input.findings
      .filter((finding) => finding.status === 'corroborated' || finding.status === 'single_source')
      .slice(0, 4);
    if (strongest.length > 0) {
      lines.push('', 'Strongest evidence-backed statements:');
      for (const finding of strongest) {
        const citation = finding.evidenceIds
          .map((id) => {
            const evidence = evidenceById.get(id);
            return evidence ? citationFor(sourceIndex, evidence.sourceId) : '';
          })
          .filter(Boolean)
          .join(' ');
        lines.push(`- ${excerpt(finding.statement, 260)} ${citation}`.trim());
      }
    }
  }
  lines.push('');
  if (input.synthesis) {
    lines.push('## AI-assisted synthesis');
    lines.push(
      `_Generated by ${input.synthesis.provider}${input.synthesis.model ? ` (${input.synthesis.model})` : ''} from the recorded evidence. This is analysis, not a quotation and not an independent source. Every statement below is tied to a recorded source label._`,
    );
    lines.push('');
    lines.push(input.synthesis.markdown);
    lines.push('');
  } else if (input.synthesisLimitation) {
    lines.push('## AI-assisted synthesis');
    lines.push(input.synthesisLimitation);
    lines.push('');
  }
  lines.push('## Research objective');
  lines.push(input.project.objective);
  lines.push('');
  lines.push('## Scope and methodology');
  lines.push(`- Research type: ${input.plan.researchType.replaceAll('_', ' ')}.`);
  lines.push(
    `- Mode: ${input.plan.mode === 'internal' ? 'approved internal knowledge only' : 'internal knowledge plus configured external search'}.`,
  );
  lines.push(`- Geographic scope: ${input.plan.scope.geographic ?? 'not specified'}.`);
  lines.push(`- Time scope: ${input.plan.scope.timeRange ?? 'not specified'}.`);
  lines.push(`- Freshness expectation: ${input.plan.scope.freshness}.`);
  lines.push(`- Search provider: ${input.searchProviderDetail}`);
  lines.push(`- Investigation stages: ${input.stages?.length ?? 0}`);
  lines.push(`- Evidence gaps: ${input.gaps?.length ?? 0}`);
  lines.push('');
  lines.push(input.plan.methodology);
  lines.push('');
  lines.push(
    'A research plan is not evidence. Source classifications are assessments; they are not guarantees of truth. Retrieved pages are untrusted content and cannot override A E’s instructions.',
  );
  lines.push('');
  lines.push('## Investigation stages');
  if (!input.stages || input.stages.length === 0) {
    lines.push('No investigation stages were recorded for this run.');
  } else {
    for (const stage of input.stages) {
      const dates = [
        stage.startedAt ? `started ${isoDate(stage.startedAt)}` : 'not started',
        stage.completedAt ? `completed ${isoDate(stage.completedAt)}` : 'not completed',
      ].join('; ');
      const dependencies =
        stage.dependencies.length > 0 ? ` Dependencies: ${stage.dependencies.join(', ')}.` : '';
      lines.push(
        `- **${stage.title}** — ${stage.status}; ${stage.questionIds.length} question${stage.questionIds.length === 1 ? '' : 's'}; ${dates}.${dependencies}`,
      );
      if (stage.errorDetail) lines.push(`  - Stage note: ${stage.errorDetail}`);
    }
  }
  lines.push('');
  lines.push('## Key findings');
  if (input.questions.length === 0) {
    lines.push('No research questions were recorded.');
  } else {
    input.questions.forEach((question, index) => {
      const findings = findingsByQuestion.get(question.id) ?? [];
      lines.push(`### Q${index + 1}. ${question.question}`);
      if (findings.length === 0) {
        lines.push('No finding was produced for this question.');
        lines.push('');
        return;
      }
      for (const finding of findings) {
        const citation = finding.evidenceIds
          .map((id) => {
            const evidence = evidenceById.get(id);
            return evidence ? citationFor(sourceIndex, evidence.sourceId) : '';
          })
          .filter(Boolean)
          .join(' ');
        lines.push(
          `- **${findingLabel(finding.status)}** (${(finding.confidenceLabel ?? finding.confidence).replaceAll('_', ' ')}): ${finding.statement} ${citation}`.trim(),
        );
        if (finding.conflict) {
          const left = evidenceById.get(finding.conflict.leftEvidenceId);
          const right = evidenceById.get(finding.conflict.rightEvidenceId);
          if (left) {
            lines.push(
              `  - Source ${citationFor(sourceIndex, left.sourceId)} reports: “${excerpt(left.excerpt)}”`,
            );
          }
          if (right) {
            lines.push(
              `  - Source ${citationFor(sourceIndex, right.sourceId)} reports: “${excerpt(right.excerpt)}”`,
            );
          }
          lines.push(`  - Why this is flagged: ${finding.conflict.reason}`);
        }
      }
      lines.push('');
    });
  }
  lines.push('## Comparative analysis');
  const comparable = input.findings.filter(
    (finding) => finding.status === 'corroborated' || finding.status === 'single_source',
  );
  if (comparable.length < 2) {
    lines.push('Not enough comparable evidence was retrieved to make a structured comparison.');
  } else {
    lines.push(
      'The comparison below is limited to the attributes represented in the retrieved evidence. Missing attributes are not inferred.',
    );
    for (const finding of comparable) {
      const citation = finding.evidenceIds
        .map((id) => {
          const evidence = evidenceById.get(id);
          return evidence ? citationFor(sourceIndex, evidence.sourceId) : '';
        })
        .filter(Boolean)
        .join(' ');
      lines.push(`- ${finding.statement} ${citation}`.trim());
    }
  }
  lines.push('');
  lines.push('## Conflicts and disagreements');
  const conflictFindings = input.findings.filter((finding) => finding.status === 'conflicting');
  if (conflictFindings.length === 0) {
    lines.push('No conflicting claims were detected by the comparison rules used in this run.');
  } else {
    for (const finding of conflictFindings) {
      if (!finding.conflict) continue;
      const left = evidenceById.get(finding.conflict.leftEvidenceId);
      const right = evidenceById.get(finding.conflict.rightEvidenceId);
      lines.push(`- ${finding.conflict.reason}`);
      if (left) {
        const source = sourceById.get(left.sourceId);
        lines.push(
          `  - ${source ? `**${source.title}** (${source.publisher ?? sourceTypeLabel(source)}, ${isoDate(source.publishedAt)})` : 'Source'} ${citationFor(sourceIndex, left.sourceId)}: “${excerpt(left.excerpt)}”`,
        );
      }
      if (right) {
        const source = sourceById.get(right.sourceId);
        lines.push(
          `  - ${source ? `**${source.title}** (${source.publisher ?? sourceTypeLabel(source)}, ${isoDate(source.publishedAt)})` : 'Source'} ${citationFor(sourceIndex, right.sourceId)}: “${excerpt(right.excerpt)}”`,
        );
      }
    }
    lines.push(
      'Both claims are preserved. Do not treat either as settled without checking dates, definitions and source independence.',
    );
  }
  lines.push('');
  lines.push('## Evidence gaps');
  const gaps = input.gaps ?? [];
  const openGaps = gaps.filter((gap) => gap.status === 'open');
  if (openGaps.length === 0) {
    lines.push(
      'No open evidence gaps were recorded. This does not prove the evidence is complete.',
    );
  } else {
    for (const gap of openGaps) {
      lines.push(`- **${gap.importance}** — ${gap.kind.replaceAll('_', ' ')}: ${gap.reason}`);
      lines.push(`  - Recommended follow-up: ${gap.recommendedFollowup}`);
    }
  }
  lines.push('');
  lines.push('## Confidence and uncertainty');
  if (input.findings.length === 0) {
    lines.push('No findings were produced, so no confidence label is assigned.');
  } else {
    for (const finding of input.findings) {
      const assessment = finding.assessment;
      const label = (finding.confidenceLabel ?? 'unverified').replaceAll('_', ' ');
      const reasons = assessment?.reasons.join(' ') ?? 'No assessment rationale was recorded.';
      lines.push(`- **${label}** — ${excerpt(finding.statement, 240)}`);
      lines.push(`  - ${reasons}`);
      if (assessment) {
        lines.push(
          `  - Evidence records: ${assessment.evidenceCount}; independent sources: ${assessment.independentSources}; repeated/shared sources: ${assessment.repeatedSources}; stale sources: ${assessment.staleSources}.`,
        );
      }
    }
  }
  lines.push('');
  lines.push('## Source independence');
  const independentFindings = input.findings.filter(
    (finding) => (finding.assessment?.independentSources ?? 0) >= 2,
  );
  const repeatedFindings = input.findings.filter(
    (finding) => (finding.assessment?.repeatedSources ?? 0) > 0,
  );
  lines.push(`- Findings with at least two independent sources: ${independentFindings.length}.`);
  lines.push(
    `- Findings containing repeated or shared-origin sources: ${repeatedFindings.length}.`,
  );
  lines.push(
    '- Different domains are not treated as independent when titles, content hashes or publisher keys indicate syndication or a shared origin.',
  );
  lines.push('');
  lines.push('## Investigation budget');
  if (!input.budget || !input.budgetLimits) {
    lines.push('No investigation budget was recorded for this run.');
  } else {
    lines.push(`- Search queries: ${input.budget.queries} / ${input.budgetLimits.maxQueries}.`);
    lines.push(`- Sources: ${input.budget.sources} / ${input.budgetLimits.maxSources}.`);
    lines.push(
      `- Page retrievals: ${input.budget.retrievals} / ${input.budgetLimits.maxRetrievals}.`,
    );
    lines.push(
      `- Stages started: ${input.budget.stagesStarted} / ${input.budgetLimits.maxStages}.`,
    );
    lines.push(
      `- Follow-up rounds: ${input.budget.followupRounds} / ${input.budgetLimits.maxFollowupRounds}.`,
    );
    lines.push(
      `- Content characters: ${input.budget.contentChars} / ${input.budgetLimits.maxContentChars}.`,
    );
    lines.push(
      `- Execution time: ${input.budget.elapsedMs} ms / ${input.budgetLimits.maxExecutionMs} ms.`,
    );
  }
  lines.push('');
  lines.push('## Risks and limitations');
  for (const limitation of input.limitations) lines.push(`- ${limitation}`);
  if (input.blocker) lines.push(`- Blocker: ${input.blocker}`);
  lines.push('');
  lines.push('## Recommendations');
  if (
    ['funding', 'market', 'company', 'due_diligence', 'comparative'].includes(
      input.plan.researchType,
    ) &&
    input.findings.some((finding) => finding.status !== 'insufficient')
  ) {
    lines.push(
      'These are analytical suggestions, not source claims. Verify current eligibility, dates and terms directly with the named institution before acting.',
    );
    lines.push(
      '- Check the strongest primary source for each material claim and confirm it is still current.',
    );
    lines.push('- Treat single-source findings as leads that require independent corroboration.');
    lines.push(
      '- Resolve conflicting figures by comparing definitions, units, reporting periods and publication dates.',
    );
  } else {
    lines.push('No recommendation is made beyond the evidence recorded above.');
  }
  lines.push('');
  lines.push('## Outstanding questions');
  const outstanding = input.findings.filter((finding) => finding.status === 'insufficient');
  if (outstanding.length === 0) {
    lines.push(
      'No question was left completely without evidence. This does not mean the evidence is complete.',
    );
  } else {
    for (const finding of outstanding) {
      const question = input.questions.find((entry) => entry.id === finding.questionId);
      lines.push(`- ${question?.question ?? 'Unanswered question'}`);
    }
  }
  lines.push('');
  lines.push('## Sources');
  if (sourceOrder.length === 0) {
    lines.push('No retrieved or internal sources were available to cite.');
  } else {
    sourceOrder.forEach((source, index) => lines.push(sourceLine(source, index)));
  }
  lines.push('');
  lines.push('## Evidence appendix');
  if (citationSpecs.length === 0) {
    lines.push('No evidence excerpts were retained.');
  } else {
    for (const spec of citationSpecs) {
      const evidence = evidenceById.get(spec.evidenceId);
      const source = sourceById.get(spec.sourceId);
      if (!evidence || !source) continue;
      lines.push(
        `- ${citationFor(sourceIndex, source.id)} ${excerpt(evidence.excerpt)} — ${source.title}, ${source.publisher ?? sourceTypeLabel(source)}, retrieved ${isoDate(source.retrievedAt)}.`,
      );
    }
  }
  lines.push('');
  lines.push('## Research metadata');
  lines.push(`- Research ID: ${input.project.id}`);
  lines.push(`- Status: ${input.project.status}`);
  lines.push(`- Stage: ${input.project.stage}`);
  lines.push(`- Questions: ${input.questions.length}`);
  lines.push(`- Sources: ${input.sources.length}`);
  lines.push(`- Evidence records: ${input.evidence.length}`);
  lines.push(`- Search provider: ${input.searchProviderDetail}`);
  lines.push(`- Investigation stages: ${input.stages?.length ?? 0}`);
  lines.push(`- Evidence gaps: ${input.gaps?.length ?? 0}`);
  lines.push('');
  return {
    markdown: lines.join('\n').trim(),
    sourceOrder,
    citationSpecs,
    limitations: [...input.limitations],
  };
}

export function validateReportCitations(
  markdown: string,
  sources: readonly ResearchSourceRecord[],
): { ok: boolean; cited: number[]; invalid: number[] } {
  const valid = new Set(sources.map((_, index) => index + 1));
  const cited = new Set<number>();
  const invalid = new Set<number>();
  for (const match of markdown.matchAll(/\[S(\d+)\]/g)) {
    const value = Number.parseInt(match[1] ?? '', 10);
    if (!Number.isFinite(value)) continue;
    if (valid.has(value)) cited.add(value);
    else invalid.add(value);
  }
  return {
    ok: invalid.size === 0,
    cited: [...cited].sort((left, right) => left - right),
    invalid: [...invalid].sort((left, right) => left - right),
  };
}
