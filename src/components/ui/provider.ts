import type { ProviderConnectionState } from '@/lib/modules/intelligence';

import type { StatusTone } from './StatusPill';

export function providerTone(state: ProviderConnectionState): StatusTone {
  switch (state) {
    case 'connected':
      return 'positive';
    case 'configured_unverified':
    case 'connecting':
    case 'rate_limited':
      return 'warning';
    case 'degraded':
    case 'authentication_failed':
    case 'unavailable':
    case 'blocked':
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
    case 'connecting':
      return 'Connecting';
    case 'degraded':
      return 'Degraded';
    case 'authentication_failed':
      return 'Authentication failed';
    case 'unavailable':
      return 'Unavailable';
    case 'rate_limited':
      return 'Rate limited';
    case 'blocked':
      return 'Blocked';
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
    case 'connecting':
      return 'A live Gemini verification is in progress.';
    case 'degraded':
      return 'Gemini responded, but the response could not be validated.';
    case 'authentication_failed':
      return 'Gemini rejected the API key.';
    case 'unavailable':
      return 'Gemini is temporarily unavailable.';
    case 'rate_limited':
      return 'Gemini rate limit reached.';
    case 'blocked':
      return 'Gemini blocked the request.';
    default:
      return 'Gemini API key is not configured.';
  }
}
