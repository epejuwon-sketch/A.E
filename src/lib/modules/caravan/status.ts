import { CaravanApiClient } from './client';
import type { CaravanLinkStatus } from './types';

function trimmed(value: string | undefined): string | undefined {
  const candidate = value?.trim();
  return candidate ? candidate : undefined;
}

/** Configuration-only link state. Performs no network request. */
export function readCaravanLinkStatus(): CaravanLinkStatus {
  return new CaravanApiClient({
    baseUrl: trimmed(process.env.CARAVAN_API_BASE_URL),
    token: trimmed(process.env.CARAVAN_API_TOKEN),
  }).status();
}
