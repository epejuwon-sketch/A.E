import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { BusinessIntelligenceWorkspace } from '@/components/business-intelligence/BusinessIntelligenceWorkspace';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';

export const metadata: Metadata = { title: 'Business Intelligence' };
export const dynamic = 'force-dynamic';

export default async function BusinessIntelligencePage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Business intelligence stays private"
        description="Sign in to research markets, compare competitors and keep growth evidence under your own account."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <section className="ae-card">
            <div className="ae-card__body">
              <h1 className="ae-title">Private owner area</h1>
              <p className="ae-lede">
                Business intelligence is limited to the owner account. Administrative access does
                not grant access to business evidence, opportunities or growth plans.
              </p>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const initial = await getBusinessIntelligenceService().overview(auth.session.subject);
  return <BusinessIntelligenceWorkspace initial={initial} />;
}
