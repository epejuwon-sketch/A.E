import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('continuous growth intelligence stays honest and responsive', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  await signIn(page);
  await page.goto('/business-operations', { waitUntil: 'networkidle' });
  const createHeading = page.getByRole('heading', { name: 'Create the organisation' });
  if (await createHeading.isVisible()) {
    await page.getByLabel('Organisation name').fill(`Growth intelligence ${Date.now()}`);
    await page.getByLabel('Industry').fill('Software');
    await page.getByLabel('Country').fill('Nigeria');
    await page.getByRole('button', { name: 'Create organisation' }).click();
    await expect(page.getByText(/Storage ready/)).toBeVisible();
  }
  await page.goto('/business-operations', { waitUntil: 'networkidle' });

  await page.getByRole('tab', { name: 'Sources' }).click();
  await expect(page.getByRole('heading', { name: 'Verified analytics sources' })).toBeVisible();
  await expect(page.getByText(/never asks for Google credentials/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const now = '2026-12-08T10:00:00.000Z';
  await page.route('**/api/growth-integrations/analytics**', async (route) => {
    await route.fulfill({
      json: {
        external: {
          sources: [],
          metrics: [
            {
              provider: 'google_analytics_4',
              section: 'traffic',
              metric: 'sessions',
              value: 500,
              unit: 'sessions',
              currency: null,
              sampleCount: 25,
              aggregation: 'sum',
              periodStart: '2026-11-11',
              periodEnd: '2026-12-05',
              verification: 'provider_reported',
              detail: 'Provider-reported fixture.',
            },
          ],
          limitations: ['Provider-reported fixture values are not internally verified.'],
        },
      },
    });
  });
  await page.route('**/api/growth-integrations/findings**', async (route) => {
    await route.fulfill({
      json: {
        findings: [
          {
            id: 'finding-1',
            ownerId: 'owner',
            organisationId: 'org',
            connectionId: 'connection-1',
            provider: 'google_analytics_4',
            section: 'traffic',
            metric: 'sessions',
            dimensions: {},
            currentStart: '2026-11-11',
            currentEnd: '2026-12-08',
            previousStart: '2026-10-14',
            previousEnd: '2026-11-10',
            currentValue: 500,
            previousValue: 400,
            changeAbsolute: 100,
            changePercent: 0.25,
            calculation: 'Provider-reported daily values summed within one section.',
            evidenceQuality: 'provider_reported',
            confidence: 'strong',
            limitations: ['Observed association, not causation.'],
            evidence: { observationIds: ['observation-1'] },
            dedupeKey: 'finding-dedupe',
            status: 'open',
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
    });
  });
  await page.route('**/api/growth-integrations/recommendations**', async (route) => {
    await route.fulfill({ json: { recommendations: [] } });
  });

  await page.getByRole('tab', { name: 'Analytics' }).click();
  await expect(page.getByRole('heading', { name: 'Continuous growth intelligence' })).toBeVisible();
  await expect(page.getByText('sessions · traffic')).toBeVisible();
  await expect(page.getByText('400 → 500')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analyse stored observations' })).toBeVisible();
  await expect(page.getByText('No recommendation is stored.')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
