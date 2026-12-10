import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { VigilPanel } from '@/components/vigil/VigilPanel';
import type { VigilDashboard } from '@/lib/modules/vigil';

const dashboard: VigilDashboard = {
  generatedAt: '2026-12-08T12:00:00.000Z',
  posture: {
    overallStatus: 'configured_unverified',
    controls: [
      {
        id: 'provider.gemini',
        title: 'Gemini provider verification',
        category: 'intelligence',
        status: 'configured_unverified',
        detail: 'Gemini is configured but not verified.',
        evidence: ['state=configured_unverified'],
        recommendation: 'Verify the provider from Settings.',
        observedAt: '2026-12-08T12:00:00.000Z',
      },
    ],
    counts: {
      secure_verified: 0,
      configured_unverified: 1,
      warning: 0,
      degraded: 0,
      blocked: 0,
      unknown: 0,
    },
    generatedAt: '2026-12-08T12:00:00.000Z',
    score: null,
    scoreNote: 'No security score is displayed because missing evidence must remain visible.',
  },
  counts: {
    events24h: 0,
    highSeverityEvents24h: 0,
    openIncidents: 0,
    criticalIncidents: 0,
    highIncidents: 0,
    openAnomalies: 0,
    activeSessions: 0,
    failedJobs24h: 0,
  },
  incidents: [],
  anomalies: [],
  events: [],
  permissions: {
    generatedAt: '2026-12-08T12:00:00.000Z',
    roles: [],
    capabilities: [],
    jobs: [],
    skills: [],
    sensitiveOperations: [],
    warnings: [],
    changes: [],
  },
  integrations: {
    generatedAt: '2026-12-08T12:00:00.000Z',
    providers: [],
    counts: { configured: 0, verified: 0, degraded: 0, revoked: 0, unconfigured: 0 },
    warnings: [],
    limitations: [],
  },
  dependencies: { latest: null, recent: [] },
  settings: {
    eventRetentionDays: 365,
    anomalyRetentionDays: 180,
    dependencyRetentionDays: 90,
    monitoringEnabled: true,
    notificationDedupeMinutes: 60,
    updatedAt: '2026-12-08T12:00:00.000Z',
  },
  sessions: [],
  limitations: ['VIGIL does not fabricate provider status.'],
};

describe('VIGIL panel', () => {
  it('renders honest posture language and navigates working sections', async () => {
    const user = userEvent.setup();
    render(<VigilPanel initial={dashboard} />);

    expect(screen.getByRole('heading', { name: 'VIGIL' })).toBeInTheDocument();
    expect(
      screen.getByText(/review required before this posture is considered verified/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/No security score is shown/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Integrations' }));
    expect(
      screen.getByRole('heading', { name: 'Dependency vulnerability audit' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run npm audit' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Events' }));
    expect(screen.getByRole('heading', { name: 'Event filters' })).toBeInTheDocument();
    expect(screen.getByLabelText('Severity')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Retention' }));
    expect(screen.getByRole('button', { name: 'Queue retention cleanup' })).toBeInTheDocument();
  });
});
