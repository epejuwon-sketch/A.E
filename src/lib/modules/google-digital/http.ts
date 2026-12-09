import { workspaceErrorFromStatus, WorkspaceError } from '@/lib/modules/google-workspace/errors';

export interface DigitalRawResponse {
  status: number;
  ok: boolean;
  contentType: string | null;
  header(name: string): string | null;
  text(): Promise<string>;
}

export interface DigitalRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface DigitalTransport {
  request(input: DigitalRequest): Promise<DigitalRawResponse>;
}

export function createFetchDigitalTransport(
  options: {
    fetcher?: typeof fetch;
    timeoutMs?: number;
  } = {},
): DigitalTransport {
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;
  return {
    async request(input) {
      const response = await fetcher(input.url, {
        method: input.method,
        headers: {
          accept: 'application/json',
          ...input.headers,
          ...(input.body ? { 'content-type': 'application/json; charset=utf-8' } : {}),
        },
        ...(input.body ? { body: input.body } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        status: response.status,
        ok: response.ok,
        contentType: response.headers.get('content-type'),
        header: (name) => response.headers.get(name),
        text: () => response.text(),
      };
    },
  };
}

interface GoogleErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    errors?: { reason?: string; message?: string }[];
  };
}

function safeMessage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.replace(/\s+/g, ' ').trim().slice(0, 240);
}

async function googleError(
  response: DigitalRawResponse,
  serviceId: string,
): Promise<WorkspaceError> {
  let message: string | undefined;
  try {
    const text = await response.text();
    if (text) {
      const parsed = JSON.parse(text) as GoogleErrorBody;
      message = safeMessage(parsed.error?.message ?? parsed.error?.errors?.[0]?.message);
    }
  } catch {
    message = undefined;
  }
  return workspaceErrorFromStatus(response.status, serviceId, message);
}

export async function requestDigitalJson<T>(
  transport: DigitalTransport,
  input: DigitalRequest,
  serviceId: string,
  options: { allowEmpty?: boolean } = {},
): Promise<T> {
  let response: DigitalRawResponse;
  try {
    response = await transport.request(input);
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 503,
      message: `The ${serviceId} transport failed before the provider responded.`,
      publicMessage: 'The provider could not be reached. The operation was not confirmed.',
      providerCode: 'transport_failed',
      retryable: true,
      serviceId,
    });
  }
  if (!response.ok) throw await googleError(response, serviceId);
  const text = await response.text();
  if (!text.trim()) {
    if (options.allowEmpty) return null as T;
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: `${serviceId} returned an empty response.`,
      publicMessage: 'The provider returned an empty response. The operation was not confirmed.',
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
      message: `${serviceId} returned malformed JSON.`,
      publicMessage:
        'The provider returned an unreadable response. The operation was not confirmed.',
      providerCode: 'invalid_json',
      serviceId,
    });
  }
}

export function queryString(values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}
