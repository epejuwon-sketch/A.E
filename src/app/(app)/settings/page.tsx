import type { Metadata } from 'next';

import { MotionPreference } from '@/components/settings/MotionPreference';
import { SessionControls } from '@/components/settings/SessionControls';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { providerLabel, providerTone } from '@/components/ui/provider';
import { readSession } from '@/lib/identity/cookies';
import { getEnvStatus } from '@/lib/platform/env';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { APP_VERSION } from '@/lib/version';

export const metadata: Metadata = { title: 'Settings' };

function Row({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="ae-row">
      <span className="ae-row__label">{label}</span>
      <span className={mono ? 'ae-row__value ae-row__value--mono' : 'ae-row__value'}>
        {children}
      </span>
    </div>
  );
}

export default async function SettingsPage() {
  const [provider, session] = await Promise.all([getDefaultProvider().status(), readSession()]);
  const env = getEnvStatus();
  const caravan = readCaravanLinkStatus();

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader eyebrow="Control" title="Settings">
          Configuration, access and environment. A E reports what is true now, not what is planned.
        </PageHeader>

        <section className="ae-section" aria-labelledby="settings-intelligence">
          <h2 className="ae-section__title" id="settings-intelligence">
            Intelligence
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">{provider.displayName}</h3>
              <StatusPill tone={providerTone(provider.state)}>
                {providerLabel(provider.state)}
              </StatusPill>
            </div>
            <p className="ae-card__body">{provider.detail}</p>
            <div className="ae-card__footer">
              <span className="ae-fineprint">
                Model: {provider.model ?? 'not selected'} · Only provider configured
              </span>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-appearance">
          <h2 className="ae-section__title" id="settings-appearance">
            Appearance
          </h2>
          <div className="ae-card">
            <h3 className="ae-card__title">Motion</h3>
            <div className="ae-card__body">
              <MotionPreference />
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-access">
          <h2 className="ae-section__title" id="settings-access">
            Session and access
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Session</h3>
              <StatusPill tone={session ? 'positive' : 'neutral'}>
                {session ? session.role : 'none'}
              </StatusPill>
            </div>
            <div className="ae-card__body">
              <SessionControls
                authenticated={Boolean(session)}
                devSessionEnabled={env.capabilities.devSession}
                adminAllowed={
                  env.capabilities.devSession && env.capabilities.sessionSigning !== 'missing'
                }
              />
            </div>
            <div className="ae-card__footer">
              <span className="ae-fineprint">
                {session
                  ? `Signed in as ${session.subject}. Expires ${new Date(session.expiresAt)
                      .toISOString()
                      .slice(0, 16)
                      .replace('T', ' ')} UTC.`
                  : 'No session cookie is present.'}
              </span>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-environment">
          <h2 className="ae-section__title" id="settings-environment">
            Environment
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Environment">{env.environment}</Row>
              <Row label="Version" mono>
                {APP_VERSION}
              </Row>
              <Row label="Session signing">{env.capabilities.sessionSigning}</Row>
              <Row label="Intelligence configuration">{env.capabilities.intelligenceProvider}</Row>
              <Row label="CARAVAN link">{caravan.state.replaceAll('_', ' ')}</Row>
            </div>
          </div>

          {env.issues.length > 0 ? (
            <div className="ae-card">
              <h3 className="ae-card__title">Configuration issues</h3>
              <ul className="ae-list" style={{ marginTop: 'var(--ae-space-2)' }}>
                {env.issues.map((issue) => (
                  <li key={`${issue.variable}-${issue.message}`}>
                    <strong>{issue.variable}</strong> — {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {env.warnings.length > 0 ? (
            <div className="ae-card">
              <h3 className="ae-card__title">Notices</h3>
              <ul className="ae-list ae-list--tight" style={{ marginTop: 'var(--ae-space-2)' }}>
                {env.warnings.map((warning) => (
                  <li key={`${warning.variable}-${warning.message}`}>
                    <strong>{warning.variable}</strong> — {warning.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="ae-section" aria-labelledby="settings-security">
          <h2 className="ae-section__title" id="settings-security">
            Security posture
          </h2>
          <div className="ae-card">
            <ul className="ae-list">
              <li>
                Secrets live only in the server environment and are excluded from source control.
              </li>
              <li>
                Sessions are HMAC-signed, HttpOnly, SameSite cookies; administrative access is a
                separate role.
              </li>
              <li>
                Responses carry a nonce-based Content Security Policy and strict transport headers.
              </li>
              <li>All API input is schema-validated and cross-site state changes are rejected.</li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
