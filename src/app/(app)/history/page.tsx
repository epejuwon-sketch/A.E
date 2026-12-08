import type { Metadata } from 'next';

import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { conversationRepository } from '@/lib/modules/conversation';

export const metadata: Metadata = { title: 'History' };
export const dynamic = 'force-dynamic';

export default async function HistoryPage() {
  const [status, conversations] = await Promise.all([
    conversationRepository.describe(),
    conversationRepository.list(),
  ]);

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader
          eyebrow="Memory"
          title="History"
          aside={
            <StatusPill tone={status.state === 'ready' ? 'positive' : 'neutral'}>
              {conversations.length} conversations
            </StatusPill>
          }
        >
          Past conversations will live here once durable storage is connected. Nothing is retained
          yet.
        </PageHeader>

        <div className="ae-card">
          <div className="ae-empty" style={{ padding: 'var(--ae-space-8) 0' }}>
            <h2 className="ae-empty__title" style={{ fontSize: 'var(--ae-text-title)' }}>
              No conversations yet
            </h2>
            <p className="ae-empty__body">{status.detail}</p>
          </div>
        </div>

        <div className="ae-card ae-card--flush" style={{ marginTop: 'var(--ae-space-5)' }}>
          <div className="ae-rows">
            <div className="ae-row">
              <span className="ae-row__label">Storage</span>
              <span className="ae-row__value">
                <StatusPill tone={status.state === 'ready' ? 'positive' : 'warning'}>
                  {status.state}
                </StatusPill>
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Retention</span>
              <span className="ae-row__value">Not configured</span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Last activity</span>
              <span className="ae-row__value">—</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
