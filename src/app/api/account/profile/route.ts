import { z } from 'zod';

import { getOwnerService, requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

// The avatar is a base64 data URL; the service still enforces the 1.5 MB limit.
const PROFILE_BODY_BYTES = 2_100_000;

const notificationSchema = z
  .object({
    securityAlerts: z.boolean().optional(),
    taskCompletion: z.boolean().optional(),
    productUpdates: z.boolean().optional(),
    weeklyDigest: z.boolean().optional(),
  })
  .optional();

const securitySchema = z
  .object({
    signOutOtherSessionsOnPasswordChange: z.boolean().optional(),
    requireReauthenticationForSensitiveChanges: z.boolean().optional(),
    recoveryDeliveryConfigured: z.boolean().optional(),
  })
  .optional();

const profileSchema = z.object({
  username: z.string().trim().min(2).max(80).optional(),
  email: z.email().max(320).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  preferredName: z.string().trim().max(120).nullable().optional(),
  avatarDataUrl: z.string().max(1_500_000).nullable().optional(),
  timeZone: z.string().min(1).max(100).optional(),
  language: z.string().min(2).max(20).optional(),
  dateFormat: z.enum(['auto', 'iso', 'dmy', 'mdy']).optional(),
  timeFormat: z.enum(['auto', '12h', '24h']).optional(),
  notificationPreferences: notificationSchema,
  securityPreferences: securitySchema,
  currentPassword: z.string().min(1).max(512).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    const service = getOwnerService();
    await service.ensureProfile();
    return noStoreJson({
      profile: await service.getProfile(),
      bootstrap: await service.bootstrapStatus(),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    const payload = await readJsonBody(request, profileSchema, PROFILE_BODY_BYTES);
    const profile = await getOwnerService().updateProfile(payload);
    logger.info('account.profile_updated', { requestId: id, subject: session.subject });
    return noStoreJson({ profile, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('account.profile_update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
