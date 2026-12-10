import { z } from 'zod';

import type { RegisteredJobType } from './types';

const safeId = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/);
const reason = z.string().trim().min(3).max(500);
const empty = z.object({}).strict();
const retention = z
  .object({
    eventRetentionDays: z.number().int().min(1).max(3_650),
    anomalyRetentionDays: z.number().int().min(1).max(3_650),
    dependencyRetentionDays: z.number().int().min(1).max(3_650),
  })
  .strict();

export const VIGIL_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'vigil.security.scan',
    name: 'VIGIL security scan',
    description:
      'Evaluates deterministic detection rules over existing audit and Waterflow evidence. It creates alerts and incidents but performs no destructive response.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['vigil.manage'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: empty,
  },
  {
    id: 'vigil.dependencies.scan',
    name: 'VIGIL dependency audit',
    description:
      'Runs the existing npm audit tooling against this repository and records vulnerability evidence. VIGIL never updates dependencies automatically.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['vigil.manage'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: empty,
  },
  {
    id: 'vigil.retention.prune',
    name: 'VIGIL retention cleanup',
    description:
      'Deletes only expired VIGIL-owned event rows and unreferenced derived evidence. Incidents and any evidence referenced by an incident are preserved.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['vigil.manage'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: retention,
  },
  {
    id: 'vigil.response.revoke_session',
    name: 'VIGIL revoke owner session',
    description:
      'Revokes one selected owner session after exact owner approval. The acting session cannot be the target.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['vigil.response'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z
      .object({ incidentId: safeId, sessionId: safeId, actingSessionId: safeId, reason })
      .strict(),
  },
  {
    id: 'vigil.response.suspend_skill',
    name: 'VIGIL suspend skill',
    description:
      'Suspends one Skillforge skill through its existing lifecycle service after exact owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['vigil.response'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z.object({ incidentId: safeId, skillId: safeId, reason }).strict(),
  },
  {
    id: 'vigil.response.pause_job',
    name: 'VIGIL pause job',
    description:
      'Pauses one eligible queued or waiting job through the existing durable job service after exact owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['vigil.response'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z.object({ incidentId: safeId, jobId: safeId, reason }).strict(),
  },
  {
    id: 'vigil.response.disconnect_integration',
    name: 'VIGIL disconnect Google service',
    description:
      'Disconnects one Google service through the existing integration service after exact owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['vigil.response'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z.object({ incidentId: safeId, serviceId: safeId, reason }).strict(),
  },
];
