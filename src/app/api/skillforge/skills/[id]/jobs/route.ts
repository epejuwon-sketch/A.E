import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getJobService } from '@/lib/modules/jobs';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { skillJobActionSchema } from '@/lib/modules/skillforge/api-schemas';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const { id: skillId } = await context.params;
    const payload = await readJsonBody(request, skillJobActionSchema, 256 * 1024);
    const service = getSkillforgeService();
    const skill = await service.get(session.subject, skillId);
    if (!skill) throw new ValidationError('Skill not found.');

    if (payload.action === 'suspend') {
      const suspended = await service.suspend(session.subject, skillId, payload.reason);
      return noStoreJson({ skill: suspended, requestId: id });
    }

    if (payload.action === 'activate') {
      const target = skill.versions.find((version) => version.version === payload.version);
      if (!target?.validation || target.validation.validationHash !== payload.validationHash) {
        throw new ValidationError('The validation hash does not match the selected version.');
      }
      if (target.status !== 'awaiting_approval') {
        throw new ValidationError(
          'Only a validated version awaiting approval can be activated. Revalidate superseded or suspended versions.',
        );
      }
      if (!target.validation.activatable) {
        throw new ValidationError('This version is draft-only or failed validation.');
      }
      const created = await getJobService().createJob(session.subject, {
        jobType: 'skillforge.skill.activate',
        title: `Activate ${skill.name} v${payload.version}`,
        description: 'Activate one validated, executable Skillforge version.',
        payload: {
          skillId,
          version: payload.version,
          validationHash: payload.validationHash,
        },
        approvalRequired: true,
      });
      return noStoreJson(
        { ...created, requestId: id },
        { status: created.deduplicated ? 200 : 201 },
      );
    }

    if (payload.action === 'rollback') {
      const target = skill.versions.find((version) => version.version === payload.version);
      if (!target?.activatedAt || !target.validation?.activatable) {
        throw new ValidationError(
          'Only a previously active version with valid executable validation can be rolled back to.',
        );
      }
      const created = await getJobService().createJob(session.subject, {
        jobType: 'skillforge.skill.rollback',
        title: `Roll back ${skill.name} to v${payload.version}`,
        description: payload.reason,
        payload: { skillId, version: payload.version, reason: payload.reason },
        approvalRequired: true,
      });
      return noStoreJson(
        { ...created, requestId: id },
        { status: created.deduplicated ? 200 : 201 },
      );
    }

    const activeVersion = skill.activeVersion;
    if (payload.version !== undefined && payload.version !== activeVersion) {
      throw new ValidationError('Only the active version can be executed.');
    }
    if (!skill.runnable) {
      throw new ValidationError(
        'This skill is not runnable. Activate a validated version and verify its required provider.',
      );
    }
    const created = await getJobService().createJob(session.subject, {
      jobType: 'skillforge.skill.run',
      title: `Run ${skill.name}${activeVersion ? ` v${activeVersion}` : ''}`,
      description: 'Execute one active Skillforge version through the bounded runtime.',
      payload: {
        skillId,
        ...(payload.version !== undefined ? { version: payload.version } : {}),
        input: payload.input,
      },
      approvalRequired: true,
    });
    return noStoreJson({ ...created, requestId: id }, { status: created.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skill.job_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
