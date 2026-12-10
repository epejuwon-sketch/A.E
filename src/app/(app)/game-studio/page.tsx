import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { GameStudioLibrary } from '@/components/game/GameStudioLibrary';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getGameService } from '@/lib/modules/game';
import { gameTemplateSummaries } from '@/lib/modules/game/presets';

export const metadata: Metadata = { title: 'Game Studio' };
export const dynamic = 'force-dynamic';

export default async function GameStudioPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Game Studio is private"
        description="Sign in as the owner to create, play and build private games."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Game Studio">
            Owner access is required. Game projects, assets and builds are never exposed to ordinary
            members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const service = getGameService();
  const projects = service.listProjects(auth.session.subject, {
    status: 'active',
    sort: 'updated',
    limit: 48,
    offset: 0,
  });
  const status = await service.status(auth.session.subject);

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-game-page">
        <PageHeader
          eyebrow="Create"
          title="Game Studio"
          aside={
            <span className="ae-inline">
              <StatusPill tone={status.runtime.bundleReady ? 'positive' : 'warning'}>
                {status.runtime.bundleReady
                  ? `runtime v${status.runtime.version}`
                  : 'runtime missing'}
              </StatusPill>
              <Link href="/3d-studio" className="ae-button ae-button--sm ae-button--quiet">
                3D Studio
              </Link>
            </span>
          }
        >
          Build playable 2D and 3D games from validated templates, shape levels and entities, then
          package a self-contained HTML build. Provider readiness is reported honestly.
        </PageHeader>
        <GameStudioLibrary initial={projects} templates={gameTemplateSummaries()} status={status} />
      </div>
    </div>
  );
}
