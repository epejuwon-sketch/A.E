import { AppError, type ErrorCode } from '@/lib/platform/errors';

export class WorkspaceError extends AppError {
  readonly providerCode: string;
  readonly retryable: boolean;
  readonly serviceId: string | null;

  constructor(input: {
    code: ErrorCode;
    status: number;
    message: string;
    publicMessage?: string;
    providerCode?: string;
    retryable?: boolean;
    serviceId?: string | null;
  }) {
    super({
      code: input.code,
      status: input.status,
      message: input.message,
      ...(input.publicMessage === undefined ? {} : { publicMessage: input.publicMessage }),
    });
    this.name = 'WorkspaceError';
    this.providerCode = input.providerCode ?? input.code;
    this.retryable = input.retryable ?? false;
    this.serviceId = input.serviceId ?? null;
  }
}

export function workspaceErrorFromStatus(
  status: number,
  serviceId: string,
  providerMessage?: string,
): WorkspaceError {
  const detail = providerMessage ? ` ${providerMessage}` : '';
  if (status === 401) {
    return new WorkspaceError({
      code: 'unauthenticated',
      status: 401,
      message: `Google rejected the stored access for ${serviceId}.${detail}`,
      publicMessage: 'Google rejected the stored access. Reconnect and verify the service.',
      providerCode: 'authentication_failed',
      serviceId,
    });
  }
  if (status === 403) {
    return new WorkspaceError({
      code: 'forbidden',
      status: 403,
      message: `Google denied ${serviceId} access.${detail}`,
      publicMessage:
        'Google denied this operation. Check scopes, API enablement, project access level and quota, then retry or reconnect.',
      providerCode: 'permission_denied',
      serviceId,
    });
  }
  if (status === 404) {
    return new WorkspaceError({
      code: 'not_found',
      status: 404,
      message: `Google did not find the requested ${serviceId} resource.${detail}`,
      publicMessage: 'That Google resource was not found or is not accessible.',
      providerCode: 'not_found',
      serviceId,
    });
  }
  if (status === 429) {
    return new WorkspaceError({
      code: 'rate_limited',
      status: 429,
      message: `Google rate-limited ${serviceId}.${detail}`,
      publicMessage: 'Google rate-limited the request. Try again shortly.',
      providerCode: 'rate_limited',
      retryable: true,
      serviceId,
    });
  }
  if (status >= 500) {
    return new WorkspaceError({
      code: 'provider_unavailable',
      status: 503,
      message: `Google ${serviceId} returned ${status}.${detail}`,
      publicMessage: 'Google is temporarily unavailable. The request was not confirmed.',
      providerCode: 'provider_unavailable',
      retryable: true,
      serviceId,
    });
  }
  return new WorkspaceError({
    code: 'validation_error',
    status: 422,
    message: `Google rejected the ${serviceId} request (${status}).${detail}`,
    publicMessage: 'Google rejected the request. Review the operation details.',
    providerCode: 'invalid_request',
    serviceId,
  });
}
