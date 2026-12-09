'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { providerDescription, providerLabel, providerTone } from '@/components/ui/provider';
import type { ProviderConnectionState } from '@/lib/modules/intelligence';

import { navItems } from './nav-items';

export function TopBar({ providerState }: { providerState: ProviderConnectionState }) {
  const pathname = usePathname();
  const current = navItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const pageLabel = pathname.startsWith('/research') ? 'Research' : current?.label;

  return (
    <header className="ae-topbar">
      <div className="ae-topbar__mark">
        <Link href="/chat" className="ae-wordmark" aria-label="A E, go to chat">
          A E
        </Link>
        {pageLabel ? <span className="ae-topbar__page">{pageLabel}</span> : null}
      </div>
      <span
        className={`ae-pill ae-pill--${providerTone(providerState)}`}
        title={providerDescription(providerState)}
      >
        <span className="ae-pill__dot" aria-hidden="true" />
        <span className="ae-pill__label">{providerLabel(providerState)}</span>
      </span>
    </header>
  );
}
