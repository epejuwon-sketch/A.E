'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { providerDescription, providerLabel, providerTone } from '@/components/ui/provider';
import type { ProviderConnectionState } from '@/lib/modules/intelligence';

import { NotificationBell } from '@/components/jobs/NotificationBell';

import { navItems } from './nav-items';

export function TopBar({
  providerState,
  authenticated,
}: {
  providerState: ProviderConnectionState;
  authenticated: boolean;
}) {
  const pathname = usePathname();
  const current = navItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const pageLabel = pathname.startsWith('/business-operations')
    ? 'Business Operations'
    : pathname.startsWith('/business-intelligence')
      ? 'Business Intelligence'
      : pathname.startsWith('/research')
        ? 'Research'
        : pathname.startsWith('/skillforge')
          ? 'SKILLFORGE'
          : pathname.startsWith('/3d-studio')
            ? '3D Studio'
            : pathname.startsWith('/game-studio')
              ? 'Game Studio'
              : pathname.startsWith('/studio')
                ? 'Creative Studio'
                : pathname.startsWith('/video-studio')
                  ? 'Video Studio'
                  : current?.label;

  return (
    <header className="ae-topbar">
      <div className="ae-topbar__mark">
        <Link href="/chat" className="ae-wordmark" aria-label="A E, go to chat">
          A E
        </Link>
        {pageLabel ? <span className="ae-topbar__page">{pageLabel}</span> : null}
      </div>
      <div className="ae-topbar__actions">
        <Link href="/3d-studio" className="ae-topbar__link" aria-label="Open 3D Studio">
          3D
        </Link>
        <Link href="/game-studio" className="ae-topbar__link" aria-label="Open Game Studio">
          Games
        </Link>
        <Link href="/video-studio" className="ae-topbar__link" aria-label="Open Video Studio">
          Video
        </Link>
        <Link href="/studio" className="ae-topbar__link" aria-label="Open Creative Studio">
          Studio
        </Link>
        <Link
          href="/business-operations"
          className="ae-topbar__link"
          aria-label="Open Business Operations"
        >
          Ops
        </Link>
        <Link
          href="/business-intelligence"
          className="ae-topbar__link"
          aria-label="Open Business Intelligence"
        >
          Business
        </Link>
        <Link href="/vigil" className="ae-topbar__link" aria-label="Open VIGIL security">
          Security
        </Link>
        <Link href="/jobs" className="ae-topbar__link" aria-label="Open Job Centre">
          Jobs
        </Link>
        <NotificationBell enabled={authenticated} />
        <span
          className={`ae-pill ae-pill--${providerTone(providerState)}`}
          title={providerDescription(providerState)}
        >
          <span className="ae-pill__dot" aria-hidden="true" />
          <span className="ae-pill__label">{providerLabel(providerState)}</span>
        </span>
      </div>
    </header>
  );
}
