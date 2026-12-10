import { getJobService } from '@/lib/modules/jobs';
import { getVideoService } from '@/lib/modules/video';
import { videoNarrationGenerateSchema } from '@/lib/modules/video/schema';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { requireVideoOwner, videoErrorResponse } from '../../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; scriptId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId, scriptId } = await context.params;
    const payload = await readJsonBody(request, videoNarrationGenerateSchema);
    const video = getVideoService();
    const project = await video.projectDetail(session.subject, projectId);
    if (!project) throw new NotFoundError('Video project not found.');
    const script = project.narration.find((entry) => entry.id === scriptId);
    if (!script) throw new NotFoundError('Narration script not found.');
    if (script.status !== 'accepted') {
      throw new ConflictError('Accept the narration script before generating audio.');
    }
    if (!(script.versions[0]?.body ?? '').trim()) {
      throw new ValidationError('Write a narration script before generating audio.');
    }
    const status = await video.status(session.subject);
    if (status.narration.serverSpeech === 'unavailable') {
      throw new ConflictError(status.narration.detail);
    }
    const version = script.currentVersion;
    const idempotencyKey = `video-narration:${projectId}:${scriptId}:${version}:${payload.voice}:${payload.language ?? 'auto'}`;
    const { job, deduplicated } = await getJobService().createJob(session.subject, {
      jobType: 'video.narration.generate',
      title: `Generate narration: ${script.title}`.slice(0, 140),
      description:
        'Owner-requested speech generation. Audio is stored only after a validated WAV artifact is returned.',
      payload: {
        projectId,
        scriptId,
        voice: payload.voice,
        ...(payload.language ? { language: payload.language } : {}),
      },
      conversationId: project.conversationId,
      projectId,
      idempotencyKey,
      priority: 55,
      notifyOn: 'always',
    });
    logger.info('video.narration_job_requested', {
      requestId: id,
      jobId: job.id,
      projectId,
      scriptId,
      deduplicated,
    });
    return noStoreJson({ job, deduplicated, requestId: id }, { status: 202 });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.generate');
  }
}
