import { workspaceErrorFromStatus, WorkspaceError } from './errors';

export interface WorkspaceRawResponse {
  status: number;
  ok: boolean;
  contentType: string | null;
  header(name: string): string | null;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array>;
}

export interface WorkspaceRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  accessToken: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | undefined;
}

export interface WorkspaceTransport {
  request(input: WorkspaceRequest): Promise<WorkspaceRawResponse>;
}

export interface FetchTransportOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export function createFetchWorkspaceTransport(
  options: FetchTransportOptions = {},
): WorkspaceTransport {
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;

  return {
    async request(input) {
      const headers: Record<string, string> = {
        authorization: `Bearer ${input.accessToken}`,
        accept: 'application/json',
        ...input.headers,
      };
      let body: BodyInit | undefined;
      if (input.body instanceof Uint8Array) {
        body = new Uint8Array(input.body);
      } else if (typeof input.body === 'string') {
        body = input.body;
      }
      const response = await fetcher(input.url, {
        method: input.method,
        headers,
        ...(body === undefined ? {} : { body }),
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        status: response.status,
        ok: response.ok,
        contentType: response.headers.get('content-type'),
        header: (name) => response.headers.get(name),
        text: () => response.text(),
        bytes: async () => new Uint8Array(await response.arrayBuffer()),
      };
    },
  };
}

interface GoogleErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: { reason?: string; message?: string }[];
  };
}

function safeProviderMessage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export async function readGoogleError(
  response: WorkspaceRawResponse,
  serviceId: string,
): Promise<WorkspaceError> {
  let message: string | undefined;
  try {
    const text = await response.text();
    if (text) {
      const parsed = JSON.parse(text) as GoogleErrorBody;
      message = safeProviderMessage(parsed.error?.message ?? parsed.error?.errors?.[0]?.message);
    }
  } catch {
    message = undefined;
  }
  return workspaceErrorFromStatus(response.status, serviceId, message);
}

export async function requestGoogleJson<T>(
  transport: WorkspaceTransport,
  input: WorkspaceRequest,
  serviceId: string,
): Promise<T> {
  let response: WorkspaceRawResponse;
  try {
    response = await transport.request(input);
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 503,
      message: `The ${serviceId} transport failed before Google responded.`,
      publicMessage: 'Google could not be reached. The operation was not confirmed.',
      providerCode: 'transport_failed',
      retryable: true,
      serviceId,
    });
  }
  if (!response.ok) throw await readGoogleError(response, serviceId);
  const text = await response.text();
  if (!text) {
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: `Google ${serviceId} returned an empty response.`,
      publicMessage: 'Google returned an empty response. The operation was not confirmed.',
      providerCode: 'empty_response',
      retryable: true,
      serviceId,
    });
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: `Google ${serviceId} returned malformed JSON.`,
      publicMessage: 'Google returned an unreadable response. The operation was not confirmed.',
      providerCode: 'invalid_json',
      serviceId,
    });
  }
}

export function googleJsonBody(value: unknown): {
  body: string;
  headers: Record<string, string>;
} {
  return {
    body: JSON.stringify(value),
    headers: { 'content-type': 'application/json; charset=utf-8' },
  };
}
