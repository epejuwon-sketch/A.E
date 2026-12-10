// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { getActionDefinition } from '@/lib/modules/business-execution';

describe('growth execution catalog', () => {
  it('registers the growth actions with approval and verification policy', () => {
    const activate = getActionDefinition('growth.campaign.activate');
    expect(activate?.approvalRequired).toBe(true);
    expect(activate?.changesExternalState).toBeFalsy();
    expect(activate?.verificationStrategy).toContain('version hash');
    expect(
      activate?.inputSchema.safeParse({
        campaignId: 'not-a-uuid',
        versionId: 'x',
        versionHash: 'short',
      }).success,
    ).toBe(false);
    const status = getActionDefinition('growth.campaign.status.update');
    expect(status?.approvalRequired).toBeFalsy();
    expect(status?.retrySafe).toBe(true);
    const lead = getActionDefinition('growth.lead.create');
    expect(lead?.permission).toBe('crm.write');
    expect(lead?.risk).toBe('medium');
    expect(getActionDefinition('growth.campaign.report.generate')?.permission).toBe(
      'report.generate',
    );
  });
});
