import type { ProviderConnectionState } from '@/lib/modules/intelligence';

import type { StatusTone } from './StatusPill';

export function providerTone(state: ProviderConnectionState): StatusTone {
  switch (state) {
    case 'connected':
      return 'positive';
    case 'configured_unverified':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function providerLabel(state: ProviderConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Verified';
    case 'configured_unverified':
      return 'Unverified';
    case 'error':
      return 'Error';
    default:
      return 'Not configured';
  }
}

export function providerDescription(state: ProviderConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Gemini connection verified.';
    case 'configured_unverified':
      return 'Gemini key present. Connection not yet verified.';
    case 'error':
      return 'Gemini reported an error.';
    default:
      return 'Gemini API key is not configured.';
  }
}
