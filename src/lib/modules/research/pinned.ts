import * as http from 'node:http';
import * as https from 'node:https';
import type { Readable } from 'node:stream';

import { ResearchFetchError, isPrivateAddress, type ResearchLookup } from './fetch';

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export interface PinnedResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Readable;
}

export type PinnedRequester = (
  url: URL,
  pinned: PinnedAddress,
  options: {
    signal?: AbortSignal;
    timeoutMs: number;
    headers: Record<string, string>;
    lookup: (
      hostname: string,
      options: unknown,
      callback: (error: Error | null, address: string, family: number) => void,
    ) => void;
  },
) => Promise<PinnedResponse>;

export async function resolvePinnedAddress(
  url: URL,
  resolver: ResearchLookup,
): Promise<PinnedAddress> {
  const answers = await resolver(url.hostname);
  if (answers.length === 0) {
    throw new ResearchFetchError('dns_failed', 'The source hostname did not resolve.');
  }
  if (answers.some((entry) => isPrivateAddress(entry.address))) {
    throw new ResearchFetchError('private_network', 'Private and local addresses are blocked.');
  }
  const first = answers[0];
  if (!first) {
    throw new ResearchFetchError('dns_failed', 'The source hostname did not resolve.');
  }
  return {
    address: first.address,
    family: first.address.includes(':') ? 6 : 4,
  };
}

export function createPinnedLookup(pinned: PinnedAddress) {
  return (
    _hostname: string,
    _options: unknown,
    callback: (error: Error | null, address: string, family: number) => void,
  ) => {
    callback(null, pinned.address, pinned.family);
  };
}

export function requestPinned(
  url: URL,
  pinned: PinnedAddress,
  options: {
    signal?: AbortSignal;
    timeoutMs: number;
    headers: Record<string, string>;
  },
): Promise<PinnedResponse> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const lookup = createPinnedLookup(pinned);
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { ...options.headers, host: url.host },
        servername: url.protocol === 'https:' ? url.hostname : undefined,
        rejectUnauthorized: true,
        lookup: lookup,
      },
      (response) => {
        response.once('end', cleanup);
        response.once('close', cleanup);
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: response,
        });
      },
    );
    const timer = setTimeout(() => {
      request.destroy(new ResearchFetchError('timeout', 'Source retrieval timed out.'));
    }, options.timeoutMs);
    timer.unref?.();
    const abort = () =>
      request.destroy(new ResearchFetchError('cancelled', 'Source retrieval was cancelled.'));
    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    request.on('error', (error) => {
      cleanup();
      reject(
        error instanceof ResearchFetchError
          ? error
          : new ResearchFetchError('fetch_failed', 'The source could not be retrieved.', {
              cause: error,
            }),
      );
    });
    request.end();
  });
}
