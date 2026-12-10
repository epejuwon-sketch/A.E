import { readSession } from '@/lib/identity/cookies';
import { getServerEnv } from '@/lib/platform/env';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import {
  getGoogleIntegrationService,
  GoogleOAuthError,
  googleServiceById,
  requireGoogleOwner,
} from '@/lib/modules/google';
import { toPublicError } from '@/lib/platform/errors';
import { requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function redirect(params: Record<string, string>): Response {
  const url = new URL('/integrations', getServerEnv().APP_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Response(null, {
    status: 303,
    headers: { location: url.toString(), 'cache-control': 'no-store' },
  });
}

function emailRedirect(params: Record<string, string>): Response {
  const url = new URL('/settings/integrations/discovered-accounts', getServerEnv().APP_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Response(null, {
    status: 303,
    headers: { location: url.toString(), 'cache-control': 'no-store' },
  });
}

export async function GET(request: Request) {
  const id = requestId(request);
  const url = new URL(request.url);
  const callbackService = url.searchParams.get('service') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  const providerError = url.searchParams.get('error');
  const stateService = state.includes('.') ? state.slice(0, state.indexOf('.')) : '';
  const isEmailConnection =
    callbackService === 'email-intelligence' || stateService === 'email-intelligence';
  const serviceId = googleServiceById(callbackService) ? callbackService : stateService;

  const session = await readSession();
  if (!session) {
    return isEmailConnection
      ? emailRedirect({ email: 'signin_required' })
      : redirect({ google: 'signin_required' });
  }

  if (isEmailConnection) {
    try {
      requireEmailOwner(session.subject);
      if (providerError) {
        await getEmailIntelligenceService().recordPermissionDenied(session.subject);
        return emailRedirect({ email: 'denied' });
      }
      if (!code || !state) return emailRedirect({ email: 'invalid_callback' });
      const account = await getEmailIntelligenceService().complete(session.subject, code, state);
      if (account.status === 'connected') {
        await getEmailIntelligenceService().queueInitialScan(session.subject, account.id);
      }
      const outcome =
        account.status === 'connected'
          ? 'connected'
          : account.status === 'permission_insufficient'
            ? 'incomplete'
            : 'unverified';
      logger.info('email.oauth.connected', {
        requestId: id,
        accountId: account.id,
        status: account.status,
      });
      return emailRedirect({ email: outcome, account: account.id });
    } catch (error) {
      const codeValue = error instanceof GoogleOAuthError ? error.code : 'request_failed';
      const { status } = toPublicError(error);
      if (status >= 500) logger.error('email.oauth.callback_failed', { requestId: id, error });
      else logger.warn('email.oauth.callback_rejected', { requestId: id, code: codeValue });
      return emailRedirect({ email: 'error', reason: codeValue });
    }
  }

  try {
    requireGoogleOwner(session.subject);
    if (!googleServiceById(serviceId)) return redirect({ google: 'invalid_service' });
    if (providerError) {
      await getGoogleIntegrationService().recordPermissionDenied(session.subject, serviceId);
      return redirect({ google: 'denied', service: serviceId });
    }
    if (!code || !state) return redirect({ google: 'invalid_callback', service: serviceId });

    await getGoogleIntegrationService().complete(session.subject, serviceId, code, state);
    logger.info('google.oauth.connected', { requestId: id, serviceId });
    return redirect({ google: 'connected', service: serviceId });
  } catch (error) {
    const codeValue = error instanceof GoogleOAuthError ? error.code : 'request_failed';
    const { status } = toPublicError(error);
    if (status >= 500) logger.error('google.oauth.callback_failed', { requestId: id, error });
    else logger.warn('google.oauth.callback_rejected', { requestId: id, code: codeValue });
    return redirect({ google: 'error', service: serviceId, reason: codeValue });
  }
}
