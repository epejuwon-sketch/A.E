import { describe, expect, it } from 'vitest';

import { integrationCatalog, integrationsByCategory } from '@/lib/modules/integrations';

describe('integration catalog', () => {
  it('has unique ids and a truthful note for every entry', () => {
    const ids = integrationCatalog.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of integrationCatalog) {
      expect(entry.availabilityNote.trim().length).toBeGreaterThan(0);
      if (entry.status === 'planned') {
        expect(entry.availabilityNote.toLowerCase()).toContain('later prompt');
      }
    }
  });

  it('does not describe implemented research, voice input or code execution as planned', () => {
    const byId = new Map(integrationCatalog.map((entry) => [entry.id, entry]));
    expect(byId.get('web-research')?.status).toBe('unconfigured');
    expect(byId.get('voice')?.status).toBe('unconfigured');
    expect(byId.get('code-execution')?.status).toBe('unconfigured');
    expect(byId.get('web-research')?.availabilityNote).toContain('Tavily');
    expect(byId.get('voice')?.availabilityNote).toContain('Spoken replies are not implemented');
    expect(byId.get('code-execution')?.availabilityNote).toContain('Docker');
  });

  it('groups every entry under its category', () => {
    const grouped = integrationsByCategory();
    const total = [...grouped.values()].reduce((count, entries) => count + entries.length, 0);
    expect(total).toBe(integrationCatalog.length);
  });
});
