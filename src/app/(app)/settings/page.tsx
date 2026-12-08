import type { Metadata } from 'next';
import Link from 'next/link';

import { SessionControls } from '@/components/auth/SessionControls';
import { MotionPreference } from '@/components/settings/MotionPreference';
import { ProviderVerification } from '@/components/settings/ProviderVerification';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';

import { getPageAuth } from '@/lib/identity/page-auth';
import { listCapabilities } from '@/lib/modules/capabilities';
import { getConversationRepository } from '@/lib/modules/conversation';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getEnvStatus } from '@/lib/platform/env';
import { APP_VERSION } from '@/lib/version';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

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

function providerStateTone(state: string): 'positive' | 'neutral' | 'warning' {
  if (state === 'available') return 'positive';
  if (state === 'configured_unverified') return 'warning';
  return 'neutral';
}

export default async function SettingsPage() {
  const auth = await getPageAuth();
  const [provider, storage] = await Promise.all([
    getDefaultProvider().status(),
    getConversationRepository().describe(),
  ]);
  const capabilities = listCapabilities({ provider, storageReady: storage.state === 'ready' });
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
            <ProviderVerification initialStatus={provider} />
          </div>
          <p className="ae-fineprint" style={{ marginTop: 'var(--ae-space-3)' }}>
            Only provider configured. There is no silent fallback to another provider.
          </p>
        </section>

        <section className="ae-section" aria-labelledby="settings-capabilities">
          <h2 className="ae-section__title" id="settings-capabilities">
            Capabilities
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              {capabilities.map((capability) => (
                <Row key={capability.id} label={capability.name}>
                  <span className="ae-inline">
                    <StatusPill
                      tone={
                        capability.status === 'operational'
                          ? 'positive'
                          : capability.status === 'configured_unverified'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {capability.status.replaceAll('_', ' ')}
                    </StatusPill>
                    <span className="ae-fineprint">{capability.description}</span>
                  </span>
                </Row>
              ))}
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-conversations">
          <h2 className="ae-section__title" id="settings-conversations">
            Conversations
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Durable storage</h3>
              <StatusPill tone={storage.state === 'ready' ? 'positive' : 'warning'}>
                {storage.state}
              </StatusPill>
            </div>
            <p className="ae-card__body">{storage.detail}</p>
            <div className="ae-card__footer">
              <Link href="/history" className="ae-button ae-button--sm">
                Open history
              </Link>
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
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Typography</h3>
              <Link href="/settings/typography" className="ae-button ae-button--sm">
                Open specimen
              </Link>
            </div>
            <p className="ae-card__body">
              Orbitron for the A E wordmark and display numerals, Oxanium for interface labels and
              titles, Inter for message text. All three are self-hosted with their OFL licences.
            </p>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-access">
          <h2 className="ae-section__title" id="settings-access">
            Session and access
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Session</h3>
              <StatusPill tone={auth.session ? 'positive' : 'neutral'}>
                {auth.session ? auth.session.role : 'none'}
              </StatusPill>
            </div>
            <div className="ae-card__body">
              <SessionControls
                authenticated={Boolean(auth.session)}
                sessionRole={auth.session?.role ?? null}
                expiresAt={auth.session ? new Date(auth.session.expiresAt).toISOString() : null}
                providers={auth.providers}
                devSessionEnabled={auth.devSessionEnabled}
                devAdminEnabled={auth.devAdminEnabled}
              />
            </div>
          </div>

          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              {auth.providers.map((entry) => (
                <Row key={entry.id} label={entry.displayName}>
                  <span className="ae-inline">
                    <StatusPill tone={providerStateTone(entry.state)}>{entry.state}</StatusPill>
                    <span className="ae-fineprint">{entry.detail}</span>
                  </span>
                </Row>
              ))}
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
              <Row label="Conversation database">{env.capabilities.conversationDatabase}</Row>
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
                Sessions are HMAC-signed, HttpOnly, SameSite cookies backed by a server-side
                registry, so logout and revocation take effect immediately.
              </li>
              <li>Conversation reads and writes are scoped to the session subject.</li>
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
