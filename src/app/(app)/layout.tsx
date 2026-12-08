import { BottomNav } from '@/components/shell/BottomNav';
import { SideRail } from '@/components/shell/SideRail';
import { TopBar } from '@/components/shell/TopBar';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { APP_VERSION } from '@/lib/version';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const provider = await getDefaultProvider().status();

  return (
    <div className="ae-app-shell">
      <SideRail providerState={provider.state} version={APP_VERSION} />
      <TopBar providerState={provider.state} />
      <main id="main" className="ae-main">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
