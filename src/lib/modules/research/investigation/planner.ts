import type {
  ResearchPlan,
  ResearchQuestion,
  ResearchStageKind,
} from '@/lib/modules/research/types';

export interface PlannedStage {
  key: string;
  kind: ResearchStageKind;
  title: string;
  objective: string;
  dependencies: string[];
  questionIds: string[];
}

function stage(
  key: string,
  kind: ResearchStageKind,
  title: string,
  objective: string,
  dependencies: string[],
  questionIds: string[],
): PlannedStage {
  return { key, kind, title, objective, dependencies, questionIds };
}

/**
 * Builds stages from the actual questions. No stage is created unless it has a
 * real execution purpose; comparison and synthesis are explicit, evidence-based
 * stages rather than decorative progress markers.
 */
export function planInvestigationStages(
  plan: ResearchPlan,
  questions: readonly ResearchQuestion[],
): PlannedStage[] {
  const ids = questions.map((question) => question.id);
  if (ids.length === 0) {
    return [
      stage(
        'comparison',
        'comparison',
        'Evidence comparison',
        'Compare recorded evidence and identify gaps.',
        [],
        [],
      ),
      stage(
        'synthesis',
        'synthesis',
        'Final synthesis',
        'Produce a cited report from recorded evidence.',
        ['comparison'],
        [],
      ),
    ];
  }

  const firstCount = Math.min(2, Math.max(1, Math.ceil(ids.length * 0.35)));
  const lastCount = ids.length - firstCount > 1 ? 1 : 0;
  const middleEnd = ids.length - lastCount;
  const first = ids.slice(0, firstCount);
  const middle = ids.slice(firstCount, middleEnd);
  const last = ids.slice(middleEnd);

  const stages: PlannedStage[] = [
    stage(
      'landscape',
      'landscape',
      'Landscape discovery',
      `Identify the main actors, terms and sources relevant to: ${plan.objective}`,
      [],
      first,
    ),
  ];

  if (middle.length > 0) {
    stages.push(
      stage(
        'investigation',
        'investigation',
        'Detailed investigation',
        'Investigate the identified areas and collect evidence for each question.',
        ['landscape'],
        middle,
      ),
    );
  }

  if (last.length > 0) {
    stages.push(
      stage(
        'verification',
        'verification',
        'Verification and current status',
        'Check dates, official sources, eligibility and current status.',
        [stages[stages.length - 1]?.key ?? 'landscape'],
        last,
      ),
    );
  }

  const previous = stages[stages.length - 1]?.key ?? 'landscape';
  stages.push(
    stage(
      'comparison',
      'comparison',
      'Cross-stage comparison',
      'Compare evidence across stages, assess independence and identify gaps.',
      [previous],
      [],
    ),
  );
  stages.push(
    stage(
      'synthesis',
      'synthesis',
      'Final synthesis',
      'Produce a cited report with uncertainty, conflicts and outstanding questions.',
      ['comparison'],
      [],
    ),
  );
  return stages;
}

export function planFollowupStage(
  round: number,
  dependencies: readonly string[],
  objective: string,
): PlannedStage {
  return stage(
    `follow_up_${round}`,
    'follow_up',
    `Targeted follow-up ${round}`,
    objective,
    [...dependencies],
    [],
  );
}
