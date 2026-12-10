import { z } from 'zod';

import type { OperationPermission } from '@/lib/modules/business-operations';

import type { CreateExecutionStepInput, ExecutionRisk } from './types';

export interface BusinessActionDefinition {
  capabilityId: string;
  name: string;
  description: string;
  permission: OperationPermission;
  risk: ExecutionRisk;
  approvalRequired: boolean;
  changesExternalState: boolean;
  retrySafe: boolean;
  supportsCompensation: boolean;
  verificationStrategy: string;
  inputSchema: z.ZodType<Record<string, unknown>>;
  exampleInput: Record<string, unknown>;
}

const optionalText = (max: number) => z.string().trim().max(max).optional();
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const task = z
  .object({
    title: z.string().trim().min(1).max(300),
    description: optionalText(4_000),
    dueAt: nullableText(40),
    roleId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();
const workflowStep = z
  .object({
    title: z.string().trim().min(1).max(200),
    ownerRoleId: z.uuid().nullable().optional(),
    description: optionalText(2_000),
    approvalRequired: z.boolean().optional(),
  })
  .strict();
const sopStep = z
  .object({
    title: z.string().trim().min(1).max(200),
    instructions: z.string().trim().min(1).max(8_000),
    roleId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();
const projectCreate = z
  .object({
    name: z.string().trim().min(1).max(200),
    objective: z.string().trim().min(1).max(2_000),
    departmentId: z.uuid().nullable().optional(),
    dueAt: nullableText(40),
    tasks: z.array(task).min(1).max(20),
  })
  .strict();
const projectTaskUpdate = z
  .object({
    projectId: z.uuid(),
    taskId: z.uuid(),
    status: z.enum(['pending', 'ready', 'running', 'blocked', 'completed', 'cancelled']),
    roleId: z.uuid().nullable().optional(),
    dueAt: nullableText(40),
  })
  .strict();
const contactUpdate = z
  .object({
    contactId: z.uuid(),
    kind: z.enum(['lead', 'prospect', 'customer', 'partner']).optional(),
    name: optionalText(200),
    company: nullableText(200),
    email: nullableText(320),
    phone: nullableText(50),
    source: nullableText(200),
    notes: optionalText(4_000),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();
const interactionCreate = z
  .object({
    contactId: z.uuid(),
    kind: z.enum(['note', 'call', 'meeting', 'email_draft', 'follow_up']),
    summary: z.string().trim().min(1).max(4_000),
    occurredAt: z.string().trim().max(40).optional(),
    dueAt: nullableText(40),
  })
  .strict();
const ticketCreate = z
  .object({
    subject: z.string().trim().min(1).max(300),
    description: optionalText(8_000),
    category: optionalText(100),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    departmentId: z.uuid().nullable().optional(),
    contactId: z.uuid().nullable().optional(),
  })
  .strict();
const ticketUpdate = z
  .object({
    ticketId: z.uuid(),
    status: z
      .enum(['open', 'in_progress', 'waiting', 'escalated', 'resolved', 'closed'])
      .optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    resolution: nullableText(8_000),
    feedbackRating: z.number().int().min(1).max(5).nullable().optional(),
    feedbackNote: nullableText(2_000),
  })
  .strict();
const sopCreate = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    kind: z.enum(['policy', 'procedure']),
    title: z.string().trim().min(1).max(200),
    purpose: optionalText(2_000),
    steps: z.array(sopStep).min(1).max(30),
    responsibilities: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
    approvalRequired: z.boolean().optional(),
    reviewDueAt: nullableText(40),
  })
  .strict();
const sopUpdate = z
  .object({
    sopId: z.uuid(),
    title: optionalText(200),
    purpose: optionalText(2_000),
    status: z.enum(['draft', 'under_review', 'active', 'archived']).optional(),
    steps: z.array(sopStep).min(1).max(30).optional(),
    responsibilities: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
    approvalRequired: z.boolean().optional(),
    reviewDueAt: nullableText(40),
    changeNote: optionalText(500),
  })
  .strict();
const workflowCreate = z
  .object({
    departmentId: z.uuid(),
    name: z.string().trim().min(1).max(200),
    objective: optionalText(2_000),
    steps: z.array(workflowStep).min(1).max(30),
    sopId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();
const reportGenerate = z
  .object({
    reportType: z.enum(['weekly_management', 'department', 'finance', 'sales', 'support']),
    periodStart: z.string().trim().max(40).optional(),
    periodEnd: z.string().trim().max(40).optional(),
  })
  .strict();
const researchCreate = z
  .object({
    title: optionalText(200),
    objective: z.string().trim().min(3).max(2_000),
    mode: z.enum(['internal', 'hybrid']).optional(),
    discoveryKind: z
      .enum([
        'general',
        'news',
        'company',
        'industry',
        'product',
        'technology',
        'competitor',
        'market',
        'documentation',
        'funding',
        'technical',
        'academic',
        'regulatory',
      ])
      .optional(),
  })
  .strict();
const monitorCreate = z
  .object({
    workspaceId: z.uuid(),
    name: z.string().trim().min(1).max(200),
    monitorType: z.enum([
      'competitor_announcements',
      'product_changes',
      'industry',
      'regulatory',
      'market_trends',
      'funding',
      'new_entrants',
      'pricing',
    ]),
    target: z.string().trim().min(1).max(500),
    objective: optionalText(2_000),
    cadence: z.enum(['manual', 'daily', 'weekly']).optional(),
  })
  .strict();
const summaryInput = z.object({}).strict();

function definition(
  capabilityId: string,
  name: string,
  description: string,
  permission: OperationPermission,
  inputSchema: z.ZodType<Record<string, unknown>>,
  overrides: Partial<BusinessActionDefinition> = {},
): BusinessActionDefinition {
  return {
    capabilityId,
    name,
    description,
    permission,
    risk: 'low',
    approvalRequired: false,
    changesExternalState: false,
    retrySafe: false,
    supportsCompensation: false,
    verificationStrategy: 'Read the persisted record back from its owning service.',
    inputSchema,
    exampleInput: {},
    ...overrides,
  };
}

export const BUSINESS_ACTION_DEFINITIONS: readonly BusinessActionDefinition[] = [
  definition(
    'business.project.create',
    'Create an operational project',
    'Creates a real business project and planning tasks through existing services.',
    'project.manage',
    projectCreate,
    { verificationStrategy: 'Read the project and its planning tasks back.' },
  ),
  definition(
    'business.project.task.update',
    'Update an approved project task',
    'Updates a planning-backed task. Approval-gated tasks still need their existing approval.',
    'project.manage',
    projectTaskUpdate,
    {
      retrySafe: true,
      supportsCompensation: true,
      verificationStrategy: 'Read the task back from the linked plan.',
    },
  ),
  definition(
    'business.crm.contact.update',
    'Update a CRM contact',
    'Updates an owner-entered contact and records previous values for compensation.',
    'crm.write',
    contactUpdate,
    {
      retrySafe: true,
      supportsCompensation: true,
      verificationStrategy: 'Read the contact back and compare changed fields.',
    },
  ),
  definition(
    'business.crm.interaction.record',
    'Record a CRM interaction',
    'Records a customer interaction against an existing contact.',
    'crm.write',
    interactionCreate,
    { verificationStrategy: 'Read the interaction back from operations storage.' },
  ),
  definition(
    'business.support.ticket.create',
    'Create a support ticket',
    'Creates an internal ticket. It never sends a customer message.',
    'support.write',
    ticketCreate,
    { verificationStrategy: 'Read the ticket back from operations storage.' },
  ),
  definition(
    'business.support.ticket.update',
    'Update a support ticket',
    'Updates status, priority or resolution. It never sends a reply.',
    'support.write',
    ticketUpdate,
    {
      retrySafe: true,
      supportsCompensation: true,
      verificationStrategy: 'Read the ticket back and compare stored state.',
    },
  ),
  definition(
    'business.sop.create',
    'Create an SOP draft',
    'Creates a versioned SOP policy or procedure.',
    'sop.write',
    sopCreate,
    { verificationStrategy: 'Read the SOP and its version back.' },
  ),
  definition(
    'business.sop.update',
    'Revise an SOP',
    'Creates a new immutable SOP version and preserves history.',
    'sop.write',
    sopUpdate,
    { verificationStrategy: 'Read the new SOP version and confirm the version advanced.' },
  ),
  definition(
    'business.workflow.create',
    'Create a workflow definition',
    'Creates a workflow tied to an existing department.',
    'workflow.manage',
    workflowCreate,
    { verificationStrategy: 'Read the workflow definition back.' },
  ),
  definition(
    'business.report.generate',
    'Generate an operational report',
    'Generates a report from stored owner records without claiming verified financial data.',
    'report.generate',
    reportGenerate,
    { verificationStrategy: 'Read the report back and confirm its period.' },
  ),
  definition(
    'research.request.create',
    'Create a research request',
    'Creates a research request. A request is not evidence that research ran.',
    'project.manage',
    researchCreate,
    {
      retrySafe: true,
      verificationStrategy: 'Read the research request back and compare its objective.',
    },
  ),
  definition(
    'business.monitor.create',
    'Create a business monitor',
    'Creates a monitor. If external research is unavailable it is saved paused with that limitation.',
    'project.manage',
    monitorCreate,
    {
      risk: 'medium',
      approvalRequired: true,
      changesExternalState: true,
      supportsCompensation: true,
      verificationStrategy: 'Read the monitor back and confirm its configuration.',
    },
  ),
  definition(
    'business.summary.generate',
    'Generate an internal operational summary',
    'Computes a summary from stored business records with no external side effect.',
    'report.generate',
    summaryInput,
    {
      retrySafe: true,
      verificationStrategy: 'Recompute the summary from the same stored records.',
    },
  ),
];

export function getActionDefinition(capabilityId: string): BusinessActionDefinition | null {
  return BUSINESS_ACTION_DEFINITIONS.find((action) => action.capabilityId === capabilityId) ?? null;
}

export function inferActionSteps(objective: string): CreateExecutionStepInput[] {
  const value = objective.toLowerCase();
  if (/\b(support|ticket|complaint|customer issue)\b/.test(value)) {
    return [
      {
        capabilityId: 'business.support.ticket.create',
        input: {
          subject: objective.slice(0, 300),
          description: objective,
          priority: /urgent|critical|outage/.test(value) ? 'urgent' : 'normal',
        },
      },
    ];
  }
  if (/\b(sop|procedure|policy)\b/.test(value)) {
    return [
      {
        capabilityId: 'business.sop.create',
        input: {
          kind: 'procedure',
          title: objective.slice(0, 200),
          purpose: objective,
          steps: [{ title: 'Review and complete the procedure', instructions: objective }],
        },
      },
    ];
  }
  if (/\b(research|investigate|compare)\b/.test(value)) {
    return [
      {
        capabilityId: 'research.request.create',
        input: { objective, title: objective.slice(0, 200), discoveryKind: 'general' },
      },
    ];
  }
  if (/\b(report|weekly|management report)\b/.test(value)) {
    return [
      { capabilityId: 'business.report.generate', input: { reportType: 'weekly_management' } },
    ];
  }
  if (/\b(project|launch|initiative|deliver)\b/.test(value)) {
    return [
      {
        capabilityId: 'business.project.create',
        input: {
          name: objective.slice(0, 200),
          objective,
          tasks: [{ title: objective.slice(0, 300), description: objective }],
        },
      },
    ];
  }
  return [{ capabilityId: 'business.summary.generate', input: {} }];
}
