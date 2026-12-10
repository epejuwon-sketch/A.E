// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  buildResearchPlan,
  classifyResearchType,
  detectGeography,
  detectMode,
  detectTimeRange,
} from '@/lib/modules/research';

describe('research planning', () => {
  it('classifies and decomposes a funding investigation without inventing evidence', () => {
    const plan = buildResearchPlan(
      'Research the funding landscape for Nigerian technology startups in the last 12 months.',
    );
    expect(plan.researchType).toBe('funding');
    expect(plan.mode).toBe('hybrid');
    expect(plan.scope.geographic).toBe('nigeria');
    expect(plan.scope.timeRange).toBe('last 12 months');
    expect(plan.scope.freshness).toBe('current');
    expect(plan.questions.length).toBeGreaterThanOrEqual(6);
    expect(plan.questions.map((question) => question.question).join(' ')).toMatch(
      /eligibility|deadline|currently open/i,
    );
    expect(plan.limitations.join(' ')).toMatch(/plan is not evidence/i);
    expect(plan.requiresClarification).toBe(false);
  });

  it('keeps internal project research independent from external search', () => {
    const objective = 'What do you remember about my project status and previous research?';
    expect(classifyResearchType(objective)).toBe('internal_project');
    expect(detectMode(objective, 'internal_project')).toBe('internal');
    const plan = buildResearchPlan(objective);
    expect(plan.mode).toBe('internal');
    expect(plan.scope.sourceCategories).toEqual(['internal']);
    expect(plan.limitations.join(' ')).toMatch(/internal knowledge only/i);
  });

  it('detects comparison, geography and time range', () => {
    expect(classifyResearchType('Compare these two database technologies for a UK team')).toBe(
      'comparative',
    );
    expect(detectGeography('Research the market in the United Kingdom')).toBe('united kingdom');
    expect(detectTimeRange('Find announcements from 2025')).toBe('2025');
    expect(detectTimeRange('What is current?')).toBe('current');
  });

  it('marks pronoun-only objectives as needing clarification instead of inventing a subject', () => {
    const plan = buildResearchPlan('Research this');
    expect(plan.requiresClarification).toBe(true);
    expect(plan.clarificationQuestion).toMatch(/what exactly/i);
  });
});
