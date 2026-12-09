import { z } from 'zod';

import { CLOUD_OPERATIONS } from '@/lib/modules/google-cloud';

import type { RegisteredJobType } from './types';

const projectId = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
const region = z
  .string()
  .trim()
  .regex(/^[a-z]+(?:-[a-z]+)+[0-9]$/);
const bucket = z.string().trim().min(3).max(222);
const objectName = z.string().trim().min(1).max(1_024);
const page = {
  pageSize: z.number().int().min(1).max(100).optional(),
  pageToken: z.string().trim().min(1).max(2_000).optional(),
};
const pageOnly = z.object(page);

const environmentSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Z_][A-Z0-9_]{0,63}$/),
  secret: z.string().trim().min(1).max(255),
  version: z.string().trim().min(1).max(100).optional(),
});

const stepSchema = z.object({
  name: z.string().trim().min(1).max(500),
  args: z.array(z.string().max(5_000)).max(50).optional(),
});

const buildSourceSchema = z.union([
  z.object({
    storage: z.object({
      bucket,
      object: objectName,
      generation: z.string().trim().min(1).max(100).optional(),
    }),
  }),
  z.object({
    repo: z.object({
      repoName: z.string().trim().min(1).max(500),
      branchName: z.string().trim().min(1).max(500).optional(),
      tagName: z.string().trim().min(1).max(500).optional(),
      commitSha: z.string().trim().min(1).max(100).optional(),
    }),
  }),
]);

const schemas: Record<string, z.ZodType<Record<string, unknown>>> = {
  'google.cloud.projects.list': pageOnly,
  'google.cloud.projects.inspect': z.object({ projectId }),
  'google.cloud.resources.inspect': z.object({ projectId, region: region.optional() }),
  'google.cloud.run.inspect': z.object({
    projectId,
    region,
    serviceName: z.string().trim().min(1).max(63).optional(),
    ...page,
  }),
  'google.cloud.storage.list': z
    .object({
      projectId: projectId.optional(),
      bucket: bucket.optional(),
      prefix: objectName.optional(),
      ...page,
    })
    .refine((value) => Boolean(value.projectId || value.bucket), {
      message: 'projectId or bucket is required.',
    }),
  'google.cloud.storage.inspect': z
    .object({ bucket, objectName: objectName.optional() })
    .refine((value) => Boolean(value.bucket), { message: 'bucket is required.' }),
  'google.cloud.storage.download': z.object({ bucket, objectName }),
  'google.cloud.builds.list': z.object({ projectId, ...page }),
  'google.cloud.builds.inspect': z.object({
    projectId,
    buildId: z.string().trim().min(1).max(200),
  }),
  'google.cloud.monitoring.query': z.object({
    projectId,
    filter: z.string().trim().min(1).max(500).optional(),
    startTime: z.string().trim().min(1).max(64).optional(),
    endTime: z.string().trim().min(1).max(64).optional(),
    includeDescriptors: z.boolean().optional(),
  }),
  'google.cloud.logging.search': z.object({
    projectId,
    filter: z.string().trim().min(1).max(500).optional(),
    severity: z
      .enum([
        'DEFAULT',
        'DEBUG',
        'INFO',
        'NOTICE',
        'WARNING',
        'ERROR',
        'CRITICAL',
        'ALERT',
        'EMERGENCY',
      ])
      .optional(),
    startTime: z.string().trim().min(1).max(64).optional(),
    endTime: z.string().trim().min(1).max(64).optional(),
    ...page,
  }),
  'google.firebase.projects.list': pageOnly,
  'google.firebase.projects.inspect': z.object({ projectId }),
  'google.firebase.hosting.inspect': z.object({ projectId }),
  'google.firebase.firestore.inspect': z.object({
    projectId,
    databaseId: z.string().trim().min(1).max(200).optional(),
  }),
  'google.firebase.firestore.document.read': z.object({
    projectId,
    databaseId: z.string().trim().min(1).max(200).optional(),
    documentPath: z.string().trim().min(3).max(1_500),
  }),
  'google.cloud.iam.inspect': z.object({ projectId }),
  'google.cloud.billing.summary': z.object({ projectId }),
  'google.cloud.incident.deployment': z.object({
    projectId,
    buildId: z.string().trim().min(1).max(200).optional(),
    region: region.optional(),
    serviceName: z.string().trim().min(1).max(63).optional(),
  }),
  'google.cloud.incident.service': z.object({
    projectId,
    region,
    serviceName: z.string().trim().min(1).max(63),
    windowMinutes: z.number().int().min(5).max(1_440).optional(),
  }),
  'google.cloud.incident.firebase': z.object({
    projectId,
    siteId: z.string().trim().min(1).max(200).optional(),
  }),
  'google.cloud.run.deploy': z.object({
    projectId,
    region,
    serviceName: z
      .string()
      .trim()
      .regex(/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/),
    image: z.string().trim().min(1).max(1_000),
    environment: z.array(environmentSchema).max(50).optional(),
    cpu: z.string().trim().max(20).optional(),
    memory: z.string().trim().max(20).optional(),
    minInstances: z.number().int().min(0).max(100).optional(),
    maxInstances: z.number().int().min(0).max(1_000).optional(),
    concurrency: z.number().int().min(1).max(1_000).optional(),
    timeoutSeconds: z.number().int().min(1).max(900).optional(),
  }),
  'google.cloud.run.rollback': z.object({
    projectId,
    region,
    serviceName: z
      .string()
      .trim()
      .regex(/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/),
    revision: z.string().trim().min(1).max(200),
  }),
  'google.cloud.storage.upload': z.object({
    bucket,
    objectName,
    contentType: z.enum([
      'application/json',
      'application/pdf',
      'image/jpeg',
      'image/png',
      'text/csv',
      'text/markdown',
      'text/plain',
    ]),
    contentBase64: z.string().min(1).max(2_800_000),
  }),
  'google.cloud.storage.folder.create': z.object({ bucket, prefix: objectName }),
  'google.cloud.storage.delete': z.object({ bucket, objectName }),
  'google.cloud.builds.create': z.object({
    projectId,
    source: buildSourceSchema,
    steps: z.array(stepSchema).min(1).max(10),
    images: z.array(z.string().trim().min(1).max(1_000)).max(10).optional(),
    substitutions: z.record(z.string().trim().min(1).max(200), z.string().max(2_000)).optional(),
    timeoutSeconds: z.number().int().min(1).max(3_600).optional(),
  }),
};

function define(operation: string): RegisteredJobType {
  const summary = CLOUD_OPERATIONS.find((entry) => entry.operation === operation);
  if (!summary) throw new Error(`Missing Cloud operation summary: ${operation}`);
  const payloadSchema = schemas[operation];
  if (!payloadSchema) throw new Error(`Missing Cloud operation schema: ${operation}`);
  return {
    id: operation,
    name: operation.replace(/^google\.(cloud|firebase)\./, 'Google Cloud '),
    description: summary.description,
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: summary.approvalRequired ? 'required' : 'none',
    requiredPermissions: [`${operation}.execute`],
    defaultTimeoutMs: summary.mutating ? 180_000 : 60_000,
    defaultMaxRetries: summary.mutating ? 0 : 1,
    notifyOnComplete: summary.mutating,
    capabilityIds: [operation],
    payloadSchema,
  };
}

export const CLOUD_JOB_TYPES: readonly RegisteredJobType[] = CLOUD_OPERATIONS.map((entry) =>
  define(entry.operation),
);
