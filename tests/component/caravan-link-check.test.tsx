import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaravanLinkCheck } from '@/components/caravan/CaravanLinkCheck';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CARAVAN link check', () => {
  it('shows the unconfigured state without inventing data', () => {
    render(
      <CaravanLinkCheck
        initial={{ state: 'unconfigured', detail: 'Credentials are not set.', endpointHost: null }}
      />,
    );

    expect(screen.getByText('unconfigured')).toBeInTheDocument();
    expect(screen.getByText('Credentials are not set.')).toBeInTheDocument();
  });

  it('reports an authorisation refusal from the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 403,
          json: () =>
            Promise.resolve({ error: { message: 'You do not have access to this area.' } }),
        }),
      ),
    );

    const user = userEvent.setup();
    render(
      <CaravanLinkCheck
        initial={{ state: 'unconfigured', detail: 'Credentials are not set.', endpointHost: null }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Check link' }));
    expect(await screen.findByText('You do not have access to this area.')).toBeInTheDocument();
  });

  it('renders a successful status response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              state: 'configured_unverified',
              detail: 'Credentials are present.',
              endpointHost: 'caravan.example',
            }),
        }),
      ),
    );

    const user = userEvent.setup();
    render(
      <CaravanLinkCheck
        initial={{ state: 'unconfigured', detail: 'Credentials are not set.', endpointHost: null }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Check link' }));
    expect(await screen.findByText('configured unverified')).toBeInTheDocument();
    expect(screen.getByText('Credentials are present.')).toBeInTheDocument();
  });
});
