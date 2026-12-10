import { getJobService } from '@/lib/modules/jobs';
import { getVigilService } from '@/lib/modules/vigil';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { z } from 'zod';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const empty = z.object({}).strict();

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    await readJsonBody(request, empty);
    const settings = await getVigilService().settings(session.subject);
    const job = await getJobService().createJob(session.subject, {
      jobType: 'vigil.retention.prune',
      title: 'VIGIL retention cleanup',
      description:
        'Removes expired VIGIL-owned evidence only. Incident records and evidence referenced by an incident are preserved.',
      payload: {
        eventRetentionDays: settings.eventRetentionDays,
        anomalyRetentionDays: settings.anomalyRetentionDays,
        dependencyRetentionDays: settings.dependencyRetentionDays,
      },
      approvalRequired: true,
      priority: 70,
      maxRetries: 0,
      timeoutMs: 60_000,
      notifyOn: 'always',
    });
    return noStoreJson({ job, requestId: id }, { status: 201 });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/retention');
  }
}
