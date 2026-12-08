import type { z } from 'zod';

import { getServerEnv } from '@/lib/platform/env';
import { AppError, ValidationError } from '@/lib/platform/errors';
import { err, ok, type Result } from '@/lib/platform/result';

import type { CaravanClientConfig, CaravanLinkStatus } from './types';

const DEFAULT_TIMEOUT_MS = 8_000;

function safeHost(baseUrl: string | undefined): string | null {
  if (!baseUrl) return null;
  try {
    return new URL(baseUrl).host;
  } catch {
    return null;
  }
}

function assertRelativePath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('..')) {
    throw new ValidationError('CARAVAN request paths must be relative and must not traverse.');
  }
}

/**
 * The only channel between A E and CARAVAN. CARAVAN owns its own repository,
 * database, runtime and deployment; this client speaks HTTP to its authorised
 * API and deliberately has no database driver to reach it any other way.
 */
export class CaravanApiClient {
  private readonly baseUrl?: string;
  private readonly token?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: CaravanClientConfig = {}) {
    this.baseUrl = config.baseUrl;
    this.token = config.token;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  status(): CaravanLinkStatus {
    if (!this.baseUrl || !this.token) {
      return {
        state: 'unconfigured',
        detail: 'CARAVAN_API_BASE_URL and CARAVAN_API_TOKEN are not both set.',
        endpointHost: safeHost(this.baseUrl),
      };
    }

    const host = safeHost(this.baseUrl);
    if (!host) {
      return {
        state: 'error',
        detail: 'CARAVAN_API_BASE_URL is not a valid absolute URL.',
        endpointHost: null,
      };
    }

    return {
      state: 'configured_unverified',
      detail: 'Credentials are present. A live check has not run in this build.',
      endpointHost: host,
    };
  }

  async get<T>(path: string, schema: z.ZodType<T>): Promise<Result<T>> {
    assertRelativePath(path);

    if (!this.baseUrl || !this.token) {
      return err(
        new AppError({
          code: 'configuration_error',
          status: 503,
          message: 'CARAVAN API is not configured.',
          publicMessage: 'CARAVAN is not connected yet.',
        }),
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const endpoint = new URL(this.baseUrl);
    endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}${path}`;

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        return err(
          new AppError({
            code: 'provider_unavailable',
            status: 502,
            message: `CARAVAN responded with HTTP ${response.status}.`,
            publicMessage: 'CARAVAN could not complete the request.',
          }),
        );
      }

      const payload: unknown = await response.json();
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        return err(
          new AppError({
            code: 'provider_unavailable',
            status: 502,
            message: 'CARAVAN returned an unexpected payload shape.',
            publicMessage: 'CARAVAN returned an unexpected response.',
          }),
        );
      }

      return ok(parsed.data);
    } catch (cause) {
      return err(
        new AppError({
          code: 'provider_unavailable',
          status: 502,
          message: 'CARAVAN request failed.',
          publicMessage: 'CARAVAN is not reachable right now.',
          cause,
        }),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createCaravanClient(): CaravanApiClient {
  const env = getServerEnv();
  return new CaravanApiClient({
    baseUrl: env.CARAVAN_API_BASE_URL,
    token: env.CARAVAN_API_TOKEN,
  });
}
