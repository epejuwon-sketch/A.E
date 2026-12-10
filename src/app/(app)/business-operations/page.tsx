import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { BusinessExecutionWorkspace } from '@/components/business-execution/BusinessExecutionWorkspace';
import { BusinessOperationsWorkspace } from '@/components/business-operations/BusinessOperationsWorkspace';
import { GrowthOperationsWorkspace } from '@/components/growth-operations/GrowthOperationsWorkspace';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { getGrowthOperationsService } from '@/lib/modules/growth-operations';

export const metadata: Metadata = { title: 'Business Operations' };
export const dynamic = 'force-dynamic';

export default async function BusinessOperationsPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Business operations stay private"
        description="Sign in to organise departments, coordinate work and manage owner-scoped operational records."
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
                Business operations are limited to the owner account. Administrative access does not
                grant access to customer, employee or financial records.
              </p>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const [initial, executionInitial, growthInitial] = await Promise.all([
    getBusinessOperationsService().overview(auth.session.subject),
    getBusinessExecutionService().overview(auth.session.subject),
    getGrowthOperationsService().overview(auth.session.subject),
  ]);
  return (
    <BusinessOperationsWorkspace initial={initial}>
      <GrowthOperationsWorkspace initial={growthInitial} />
      <BusinessExecutionWorkspace initial={executionInitial} />
    </BusinessOperationsWorkspace>
  );
}
