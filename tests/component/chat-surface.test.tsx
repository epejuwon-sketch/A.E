import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { ChatSurface } from '@/components/chat/ChatSurface';
import type { RepositoryStatus } from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const unconfigured: ProviderStatus = {
  id: 'gemini',
  displayName: 'Gemini',
  state: 'unconfigured',
  verified: false,
  detail: 'GEMINI_API_KEY is not set.',
  model: null,
  checkedAt: new Date().toISOString(),
};

const historyStatus: RepositoryStatus = {
  state: 'unconfigured',
  detail: 'Durable conversation storage is not connected yet.',
};

beforeEach(() => {
  window.localStorage.clear();
});

describe('chat surface', () => {
  it('keeps sending disabled while the provider is unverified', () => {
    render(<ChatSurface provider={unconfigured} history={historyStatus} />);

    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(screen.getByText(/Sending is off until Gemini is configured/)).toBeInTheDocument();
  });

  it('states that nothing is sent yet', () => {
    render(<ChatSurface provider={unconfigured} history={historyStatus} />);
    expect(screen.getByText(/nothing is sent yet/i)).toBeInTheDocument();
  });

  it('lets a suggestion fill the composer', async () => {
    const user = userEvent.setup();
    render(<ChatSurface provider={unconfigured} history={historyStatus} />);

    const suggestion = screen.getByRole('button', {
      name: 'Plan my week around three priorities.',
    });
    await user.click(suggestion);

    expect(screen.getByLabelText('Message A E')).toHaveValue(
      'Plan my week around three priorities.',
    );
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });

  it('keeps the draft on this device only', async () => {
    const user = userEvent.setup();
    render(<ChatSurface provider={unconfigured} history={historyStatus} />);

    await user.type(screen.getByLabelText('Message A E'), 'A private thought');
    await waitFor(() =>
      expect(window.localStorage.getItem('ae.chat.draft')).toBe('A private thought'),
    );
  });

  it('shows the configured-but-unverified state without claiming a connection', () => {
    render(
      <ChatSurface
        provider={{ ...unconfigured, state: 'configured_unverified', verified: false }}
        history={historyStatus}
      />,
    );

    expect(
      screen.getByText(/Sending stays off until the connection is verified/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });
});
