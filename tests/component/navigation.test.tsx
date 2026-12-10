import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BottomNav } from '@/components/shell/BottomNav';
import { SideRail } from '@/components/shell/SideRail';

vi.mock('next/navigation', () => ({ usePathname: () => '/settings' }));

describe('primary navigation', () => {
  it('renders all five destinations in the mobile tab bar', () => {
    render(<BottomNav />);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const links = within(nav).getAllByRole('link');

    expect(links).toHaveLength(5);
    expect(links.map((link) => link.textContent)).toEqual([
      'Chat',
      'Integrations',
      'History',
      'Settings',
      'CARAVAN',
    ]);
  });

  it('marks the active destination with aria-current', () => {
    render(<BottomNav />);
    const active = screen.getByRole('link', { name: 'Settings' });
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Chat' })).not.toHaveAttribute('aria-current');
  });

  it('renders the rail with the honest provider state', () => {
    render(<SideRail providerState="unconfigured" version="1.0.0-rc.1" />);
    expect(screen.getByText('Not configured')).toBeInTheDocument();
    expect(screen.getByText('Version 1.0.0-rc.1')).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link'),
    ).toHaveLength(5);
  });

  it('never presents an unverified provider as connected', () => {
    render(<SideRail providerState="configured_unverified" version="1.0.0-rc.1" />);
    expect(screen.getByText('Unverified')).toBeInTheDocument();
    expect(screen.queryByText('Verified')).not.toBeInTheDocument();
  });
});
