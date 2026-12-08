import { describe, expect, it } from 'vitest';

import { classifyRequest } from '@/lib/modules/planning';

describe('request understanding', () => {
  it('keeps simple questions conversational', () => {
    const result = classifyRequest('What is a reversible computation?');
    expect(result.kind).toBe('question');
    expect(result.requiresPlan).toBe(false);
    expect(result.approvalRequirements).toEqual([]);
  });

  it('recognises complex planning work', () => {
    const result = classifyRequest(
      'Plan the launch of my new research dashboard. First research the options, then draft a proposal, and finally prepare a verification checklist.',
    );
    expect(result.requiresPlan).toBe(true);
    expect(['planning', 'multi_step', 'research']).toContain(result.kind);
    expect(result.expectedDeliverables.length).toBeGreaterThan(0);
  });

  it('does not silently authorise external actions', () => {
    const result = classifyRequest('Email the vendor and purchase the annual plan.');
    expect(result.requiresPlan).toBe(true);
    expect(result.approvalRequirements).toEqual(
      expect.arrayContaining(['Sending messages or email', 'Spending money or making purchases']),
    );
    expect(result.risk).toBe('critical');
  });

  it('asks one focused question when an action has no recipient', () => {
    const result = classifyRequest('Send the update tomorrow.');
    expect(result.requiresPlan).toBe(true);
    expect(result.clarificationQuestion).toMatch(/who should receive/i);
  });

  it('does not treat an ambiguous pronoun as a complete requirement', () => {
    const result = classifyRequest('Plan how to fix it.');
    expect(result.missingInformation.length).toBeGreaterThan(0);
    expect(result.clarificationQuestion).toBeTruthy();
  });

  it('does not require a plan for a simple creative request', () => {
    const result = classifyRequest('Give me three name ideas for a quiet coffee shop.');
    expect(result.requiresPlan).toBe(false);
  });

  it('surfaces external dependencies without inventing access', () => {
    const result = classifyRequest('Research the best CRM and put the findings in Google Drive.');
    expect(result.externalDependencies).toEqual(
      expect.arrayContaining(['Google Drive', 'Web retrieval']),
    );
  });
});
