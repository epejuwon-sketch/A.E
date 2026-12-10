import { randomUUID } from 'node:crypto';

import type { BusinessIntelligenceService } from '@/lib/modules/business-intelligence/service';
import type { BusinessOperationsService } from '@/lib/modules/business-operations/service';
import type { ResearchService } from '@/lib/modules/research/service';
import { AuthorizationError, ConflictError, NotFoundError } from '@/lib/platform/errors';

import { getActionDefinition, type BusinessActionDefinition } from './catalog';
import { createGrowthActionAdapters } from './growth-adapters';
import type { CompensationStatus, ExecutionVerificationRecord, VerificationStatus } from './types';

export interface BusinessActionDependencies {
  operations: Pick<
    BusinessOperationsService,
    | 'overview'
    | 'createProject'
    | 'getProject'
    | 'updateProjectTask'
    | 'updateContact'
    | 'addInteraction'
    | 'createSupportTicket'
    | 'updateSupportTicket'
    | 'createSop'
    | 'updateSop'
    | 'createWorkflow'
    | 'generateReport'
    | 'authoriseInvoiceDispatch'
    | 'applyCreditNote'
    | 'applyBudgetRevision'
    | 'verifyFinancialEntry'
    | 'getInvoice'
    | 'getCreditNote'
    | 'getBudgetRevision'
    | 'getFinancialEntry'
  >;
  research: Pick<ResearchService, 'create' | 'get'>;
  business: Pick<BusinessIntelligenceService, 'overview' | 'createMonitor' | 'controlMonitor'>;
}

export interface BusinessActionContext {
  ownerId: string;
  executionId: string;
  stepId: string;
  organisationId: string;
  idempotencyKey: string;
  input: Record<string, unknown>;
  approvalId: string | null;
}

export interface BusinessActionExecution {
  status: 'completed' | 'failed' | 'blocked';
  output?: unknown;
  errorCode?: string;
  detail?: string;
  externalState: 'not_attempted' | 'unknown' | 'confirmed';
  retryable: boolean;
  compensationAvailable: boolean;
}

export interface BusinessActionVerification {
  status: VerificationStatus;
  method: string;
  expected: Record<string, unknown>;
  observed: Record<string, unknown>;
  sourceService: string;
  evidenceRef: string | null;
  detail: string;
}

export interface BusinessActionAdapter {
  definition: BusinessActionDefinition;
  execute(context: BusinessActionContext): Promise<BusinessActionExecution>;
  verify(
    context: BusinessActionContext,
    result: BusinessActionExecution,
  ): Promise<BusinessActionVerification>;
  compensate?(
    context: BusinessActionContext,
    result: BusinessActionExecution,
  ): Promise<{ status: CompensationStatus; detail: string }>;
}

function output(value: BusinessActionExecution): Record<string, unknown> {
  return value.output && typeof value.output === 'object' && !Array.isArray(value.output)
    ? (value.output as Record<string, unknown>)
    : {};
}
function string(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function completed(
  outputValue: unknown,
  externalState: BusinessActionExecution['externalState'] = 'not_attempted',
  compensationAvailable = false,
): BusinessActionExecution {
  return {
    status: 'completed',
    output: outputValue,
    externalState,
    retryable: false,
    compensationAvailable,
  };
}
function failed(code: string, detail: string, retryable = false): BusinessActionExecution {
  return {
    status: 'failed',
    errorCode: code,
    detail,
    externalState: 'not_attempted',
    retryable,
    compensationAvailable: false,
  };
}
function verified(
  expected: Record<string, unknown>,
  observed: Record<string, unknown>,
  sourceService: string,
  evidenceRef: string | null,
  detail: string,
  status: VerificationStatus = 'verified',
  method = 'Read the persisted record back.',
): BusinessActionVerification {
  return { status, method, expected, observed, sourceService, evidenceRef, detail };
}
function match(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}
function fieldsMatch(
  recordValue: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: string[],
): string[] {
  return fields.filter((field) => !match(recordValue[field], after[field]));
}

export function createBusinessActionAdapters(
  dependencies: BusinessActionDependencies,
): Map<string, BusinessActionAdapter> {
  const { operations, research, business } = dependencies;

  function adapter(
    capabilityId: string,
    execute: BusinessActionAdapter['execute'],
    verify: BusinessActionAdapter['verify'],
    compensate?: BusinessActionAdapter['compensate'],
  ): BusinessActionAdapter {
    const definition = getActionDefinition(capabilityId);
    if (!definition) throw new Error(`Unknown business action ${capabilityId}.`);
    return compensate
      ? { definition, execute, verify, compensate }
      : { definition, execute, verify };
  }

  return new Map<string, BusinessActionAdapter>([
    ...createGrowthActionAdapters(),
    [
      'finance.invoice.dispatch',
      adapter(
        'finance.invoice.dispatch',
        async (context) => {
          const input = context.input as {
            invoiceId: string;
            version: number;
            payloadHash: string;
            recipient: string;
          };
          const invoice = await operations.authoriseInvoiceDispatch(
            context.ownerId,
            input,
            context.executionId,
          );
          return completed({
            invoiceId: invoice.id,
            status: invoice.status,
            version: invoice.version,
            payloadHash: invoice.payloadHash,
            recipient: invoice.recipient,
            sent: false,
          });
        },
        async (context, result) => {
          const data = output(result);
          const invoiceId = string(data.invoiceId);
          const invoice = await operations.getInvoice(context.ownerId, invoiceId);
          const expected = {
            invoiceId,
            status: 'approved_for_dispatch',
            recipient: (context.input as { recipient?: string }).recipient ?? null,
          };
          if (!invoice || invoice.organisationId !== context.organisationId) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The invoice could not be read back for this organisation.',
              'failed',
            );
          }
          return verified(
            expected,
            {
              invoiceId: invoice.id,
              status: invoice.status,
              recipient: invoice.recipient,
              sentAt: invoice.sentAt,
            },
            'business-operations',
            `finance-invoice:${invoice.id}`,
            invoice.status === 'approved_for_dispatch'
              ? 'The exact invoice version is approved for dispatch. No external message was sent.'
              : 'The invoice is not approved for dispatch.',
            invoice.status === 'approved_for_dispatch' ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'finance.credit_note.apply',
      adapter(
        'finance.credit_note.apply',
        async (context) => {
          const input = context.input as {
            creditNoteId: string;
            version: number;
            payloadHash: string;
          };
          const note = await operations.applyCreditNote(
            context.ownerId,
            input.creditNoteId,
            input.version,
            input.payloadHash,
            context.executionId,
          );
          return completed({
            creditNoteId: note.id,
            status: note.status,
            invoiceId: note.invoiceId,
          });
        },
        async (context, result) => {
          const data = output(result);
          const creditNoteId = string(data.creditNoteId);
          const note = await operations.getCreditNote(context.ownerId, creditNoteId);
          const expected = { creditNoteId, status: 'applied' };
          if (!note || note.organisationId !== context.organisationId) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The credit note could not be read back.',
              'failed',
            );
          }
          return verified(
            expected,
            { creditNoteId: note.id, status: note.status, invoiceId: note.invoiceId },
            'business-operations',
            `finance-credit-note:${note.id}`,
            note.status === 'applied'
              ? 'The credit note is applied.'
              : 'The credit note is not applied.',
            note.status === 'applied' ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'finance.budget.revise',
      adapter(
        'finance.budget.revise',
        async (context) => {
          const input = context.input as {
            budgetId: string;
            revisionId: string;
            version: number;
            payloadHash: string;
          };
          const proposed = await operations.getBudgetRevision(context.ownerId, input.revisionId);
          if (
            !proposed ||
            proposed.organisationId !== context.organisationId ||
            proposed.budgetId !== input.budgetId
          ) {
            throw new ConflictError('The budget revision does not match the approved budget.');
          }
          const revision = await operations.applyBudgetRevision(
            context.ownerId,
            input.revisionId,
            input.version,
            input.payloadHash,
            context.executionId,
          );
          return completed({
            budgetId: revision.budgetId,
            revisionId: revision.id,
            version: revision.version,
            status: revision.status,
          });
        },
        async (context, result) => {
          const data = output(result);
          const revisionId = string(data.revisionId);
          const revision = await operations.getBudgetRevision(context.ownerId, revisionId);
          const expected = { revisionId, status: 'approved' };
          if (!revision || revision.organisationId !== context.organisationId) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The budget revision could not be read back.',
              'failed',
            );
          }
          return verified(
            expected,
            { revisionId: revision.id, status: revision.status, version: revision.version },
            'business-operations',
            `finance-budget-revision:${revision.id}`,
            revision.status === 'approved'
              ? 'The approved budget revision is applied.'
              : 'The budget revision is not applied.',
            revision.status === 'approved' ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'finance.settlement.verify',
      adapter(
        'finance.settlement.verify',
        async (context) => {
          const input = context.input as { entryId: string; evidenceRef: string };
          const entry = await operations.verifyFinancialEntry(
            context.ownerId,
            input.entryId,
            input.evidenceRef,
          );
          return completed({
            entryId: entry.id,
            verification: entry.verification,
            provenance: entry.provenance,
          });
        },
        async (context, result) => {
          const data = output(result);
          const entryId = string(data.entryId);
          const entry = await operations.getFinancialEntry(context.ownerId, entryId);
          const expected = { entryId, verification: 'verified', provenance: 'verified' };
          if (!entry || entry.organisationId !== context.organisationId) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The financial entry could not be read back.',
              'failed',
            );
          }
          return verified(
            expected,
            {
              entryId: entry.id,
              verification: entry.verification,
              provenance: entry.provenance,
              amountMinor: entry.amountMinor,
              currency: entry.currency,
            },
            'business-operations',
            `finance-entry:${entry.id}`,
            entry.verification === 'verified'
              ? 'The financial entry is independently verified.'
              : 'The financial entry is not verified.',
            entry.verification === 'verified' ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'business.project.create',
      adapter(
        'business.project.create',
        async (context) => {
          const input = context.input as {
            name: string;
            objective: string;
            departmentId?: string | null;
            dueAt?: string | null;
            tasks: Array<{
              title: string;
              description?: string;
              dueAt?: string | null;
              roleId?: string | null;
              approvalRequired?: boolean;
            }>;
          };
          const project = await operations.createProject(context.ownerId, context.organisationId, {
            name: input.name,
            objective: input.objective,
            departmentId: input.departmentId ?? null,
            dueAt: input.dueAt ?? null,
            tasks: input.tasks,
          });
          return completed({
            projectId: project.id,
            planId: project.planId,
            taskIds: project.tasks.map((task) => task.id),
          });
        },
        async (context, result) => {
          const projectId = string(output(result).projectId);
          const project = await operations.getProject(context.ownerId, projectId);
          const expected = { projectId, name: (context.input as { name?: string }).name ?? null };
          if (!project || project.organisationId !== context.organisationId) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The project could not be read back for this organisation.',
              'failed',
              'Read the created project back.',
            );
          }
          return verified(
            expected,
            {
              projectId: project.id,
              name: project.name,
              planId: project.planId,
              taskCount: project.tasks.length,
            },
            'business-operations',
            `business-project:${project.id}`,
            'The project and its linked planning tasks exist.',
          );
        },
      ),
    ],
    [
      'business.project.task.update',
      adapter(
        'business.project.task.update',
        async (context) => {
          const input = context.input as {
            projectId: string;
            taskId: string;
            status: 'pending' | 'ready' | 'running' | 'blocked' | 'completed' | 'cancelled';
            roleId?: string | null;
            dueAt?: string | null;
          };
          const project = await operations.getProject(context.ownerId, input.projectId);
          if (!project || project.organisationId !== context.organisationId)
            throw new NotFoundError('Project task not found in this organisation.');
          const task = project.tasks.find((entry) => entry.id === input.taskId);
          if (!task) throw new NotFoundError('Project task not found.');
          const updated = await operations.updateProjectTask(
            context.ownerId,
            input.projectId,
            input.taskId,
            {
              status: input.status,
              ...(input.roleId !== undefined ? { roleId: input.roleId } : {}),
              ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
            },
          );
          return completed(
            {
              projectId: input.projectId,
              taskId: input.taskId,
              status: updated.tasks.find((entry) => entry.id === input.taskId)?.status ?? null,
              before: { status: task.status, roleId: task.roleId, dueAt: task.dueAt },
            },
            'not_attempted',
            true,
          );
        },
        async (context) => {
          const input = context.input as { projectId: string; taskId: string; status: string };
          const project = await operations.getProject(context.ownerId, input.projectId);
          const task = project?.tasks.find((entry) => entry.id === input.taskId);
          const expected = { taskId: input.taskId, status: input.status };
          if (!project || project.organisationId !== context.organisationId || !task) {
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The task could not be read back.',
              'failed',
              'Read the project task back.',
            );
          }
          return verified(
            expected,
            { taskId: task.id, status: task.status },
            'business-operations',
            `business-project:${project.id}`,
            task.status === input.status
              ? 'The stored task status matches the request.'
              : 'The stored task status does not match the request.',
            task.status === input.status ? 'verified' : 'failed',
          );
        },
        async (context, result) => {
          const input = context.input as { projectId: string; taskId: string };
          const before = record(output(result).before);
          if (typeof before.status !== 'string')
            return {
              status: 'manual_recovery',
              detail: 'The previous task status was not recorded.',
            };
          try {
            await operations.updateProjectTask(context.ownerId, input.projectId, input.taskId, {
              status: before.status as
                'pending' | 'ready' | 'running' | 'blocked' | 'completed' | 'cancelled',
              roleId: typeof before.roleId === 'string' ? before.roleId : null,
              dueAt: typeof before.dueAt === 'string' ? before.dueAt : null,
            });
            return { status: 'completed', detail: 'The previous task state was restored.' };
          } catch (error) {
            return {
              status: 'manual_recovery',
              detail: error instanceof Error ? error.message : 'Task compensation failed.',
            };
          }
        },
      ),
    ],
    [
      'business.crm.contact.update',
      adapter(
        'business.crm.contact.update',
        async (context) => {
          const input = context.input as Record<string, unknown> & { contactId: string };
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const contact = overview.contacts.find((entry) => entry.id === input.contactId);
          if (!contact) throw new NotFoundError('CRM contact not found in this organisation.');
          const { contactId, ...patch } = input;
          const updated = await operations.updateContact(context.ownerId, contactId, patch);
          const fields = [
            'kind',
            'name',
            'company',
            'email',
            'phone',
            'source',
            'notes',
            'status',
          ] as const;
          return completed(
            {
              contactId,
              before: Object.fromEntries(fields.map((field) => [field, contact[field]])),
              after: Object.fromEntries(fields.map((field) => [field, updated[field]])),
            },
            'not_attempted',
            true,
          );
        },
        async (context, result) => {
          const contactId = string(output(result).contactId);
          const after = record(output(result).after);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const contact = overview.contacts.find((entry) => entry.id === contactId);
          if (!contact)
            return verified(
              { contactId },
              {},
              'business-operations',
              null,
              'The contact could not be read back.',
              'failed',
              'Read the CRM contact back.',
            );
          const fields = ['kind', 'name', 'company', 'email', 'phone', 'source', 'notes', 'status'];
          const mismatched = fieldsMatch(
            contact as unknown as Record<string, unknown>,
            after,
            fields,
          );
          return verified(
            { contactId, fields: after },
            {
              contactId,
              fields: Object.fromEntries(
                fields.map((field) => [
                  field,
                  (contact as unknown as Record<string, unknown>)[field],
                ]),
              ),
            },
            'business-operations',
            `business-crm-contact:${contactId}`,
            mismatched.length === 0
              ? 'The stored contact fields match the result.'
              : `Fields did not match: ${mismatched.join(', ')}.`,
            mismatched.length === 0 ? 'verified' : 'failed',
          );
        },
        async (context, result) => {
          const before = record(output(result).before);
          const contactId = string(output(result).contactId);
          try {
            await operations.updateContact(context.ownerId, contactId, {
              kind: before.kind as 'lead' | 'prospect' | 'customer' | 'partner',
              name: string(before.name),
              company: typeof before.company === 'string' ? before.company : null,
              email: typeof before.email === 'string' ? before.email : null,
              phone: typeof before.phone === 'string' ? before.phone : null,
              source: typeof before.source === 'string' ? before.source : null,
              notes: string(before.notes),
              status: before.status as 'active' | 'archived',
            });
            return { status: 'completed', detail: 'The previous contact fields were restored.' };
          } catch (error) {
            return {
              status: 'manual_recovery',
              detail: error instanceof Error ? error.message : 'Contact compensation failed.',
            };
          }
        },
      ),
    ],
    [
      'business.crm.interaction.record',
      adapter(
        'business.crm.interaction.record',
        async (context) => {
          const input = context.input as {
            contactId: string;
            kind: 'note' | 'call' | 'meeting' | 'email_draft' | 'follow_up';
            summary: string;
            occurredAt?: string;
            dueAt?: string | null;
          };
          const overview = await operations.overview(context.ownerId, context.organisationId);
          if (!overview.contacts.some((entry) => entry.id === input.contactId))
            throw new NotFoundError('CRM contact not found in this organisation.');
          const interaction = await operations.addInteraction(context.ownerId, input.contactId, {
            kind: input.kind,
            summary: input.summary,
            occurredAt: input.occurredAt,
            dueAt: input.dueAt ?? null,
          });
          return completed({
            interactionId: interaction.id,
            contactId: input.contactId,
            summary: interaction.summary,
          });
        },
        async (context, result) => {
          const value = output(result);
          const interactionId = string(value.interactionId);
          const contactId = string(value.contactId);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const interaction = overview.interactions.find((entry) => entry.id === interactionId);
          const expected = { interactionId, contactId, summary: string(value.summary) };
          if (!interaction || interaction.contactId !== contactId)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The interaction could not be read back.',
              'failed',
              'Read the CRM interaction back.',
            );
          return verified(
            expected,
            {
              interactionId: interaction.id,
              contactId: interaction.contactId,
              summary: interaction.summary,
            },
            'business-operations',
            `business-crm-interaction:${interaction.id}`,
            'The interaction exists for the expected contact.',
          );
        },
      ),
    ],
    [
      'business.support.ticket.create',
      adapter(
        'business.support.ticket.create',
        async (context) => {
          const input = context.input as {
            subject: string;
            description?: string;
            category?: string;
            priority?: 'low' | 'normal' | 'high' | 'urgent';
            departmentId?: string | null;
            contactId?: string | null;
          };
          const ticket = await operations.createSupportTicket(
            context.ownerId,
            context.organisationId,
            input,
          );
          return completed({ ticketId: ticket.id, subject: ticket.subject, status: ticket.status });
        },
        async (context, result) => {
          const ticketId = string(output(result).ticketId);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const ticket = overview.supportTickets.find((entry) => entry.id === ticketId);
          const expected = {
            ticketId,
            subject: (context.input as { subject?: string }).subject ?? null,
          };
          if (!ticket)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The ticket could not be read back.',
              'failed',
              'Read the support ticket back.',
            );
          return verified(
            expected,
            { ticketId: ticket.id, subject: ticket.subject, status: ticket.status },
            'business-operations',
            `business-support-ticket:${ticket.id}`,
            'The ticket exists with the expected subject.',
          );
        },
      ),
    ],
    [
      'business.support.ticket.update',
      adapter(
        'business.support.ticket.update',
        async (context) => {
          const input = context.input as {
            ticketId: string;
            status?: 'open' | 'in_progress' | 'waiting' | 'escalated' | 'resolved' | 'closed';
            priority?: 'low' | 'normal' | 'high' | 'urgent';
            resolution?: string | null;
            feedbackRating?: number | null;
            feedbackNote?: string | null;
          };
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const ticket = overview.supportTickets.find((entry) => entry.id === input.ticketId);
          if (!ticket) throw new NotFoundError('Support ticket not found in this organisation.');
          const { ticketId, ...patch } = input;
          const updated = await operations.updateSupportTicket(context.ownerId, ticketId, patch);
          const fields = [
            'status',
            'priority',
            'resolution',
            'feedbackRating',
            'feedbackNote',
          ] as const;
          return completed(
            {
              ticketId,
              before: Object.fromEntries(fields.map((field) => [field, ticket[field]])),
              after: Object.fromEntries(fields.map((field) => [field, updated[field]])),
            },
            'not_attempted',
            true,
          );
        },
        async (context, result) => {
          const value = output(result);
          const ticketId = string(value.ticketId);
          const after = record(value.after);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const ticket = overview.supportTickets.find((entry) => entry.id === ticketId);
          if (!ticket)
            return verified(
              { ticketId },
              {},
              'business-operations',
              null,
              'The ticket could not be read back.',
              'failed',
              'Read the support ticket back.',
            );
          const fields = ['status', 'priority', 'resolution', 'feedbackRating', 'feedbackNote'];
          const mismatched = fieldsMatch(
            ticket as unknown as Record<string, unknown>,
            after,
            fields,
          );
          return verified(
            { ticketId, fields: after },
            {
              ticketId,
              fields: Object.fromEntries(
                fields.map((field) => [
                  field,
                  (ticket as unknown as Record<string, unknown>)[field],
                ]),
              ),
            },
            'business-operations',
            `business-support-ticket:${ticketId}`,
            mismatched.length === 0
              ? 'The stored ticket fields match the result.'
              : `Fields did not match: ${mismatched.join(', ')}.`,
            mismatched.length === 0 ? 'verified' : 'failed',
          );
        },
        async (context, result) => {
          const before = record(output(result).before);
          const ticketId = string(output(result).ticketId);
          try {
            await operations.updateSupportTicket(context.ownerId, ticketId, {
              status: before.status as
                'open' | 'in_progress' | 'waiting' | 'escalated' | 'resolved' | 'closed',
              priority: before.priority as 'low' | 'normal' | 'high' | 'urgent',
              resolution: typeof before.resolution === 'string' ? before.resolution : null,
              feedbackRating:
                typeof before.feedbackRating === 'number' ? before.feedbackRating : null,
              feedbackNote: typeof before.feedbackNote === 'string' ? before.feedbackNote : null,
            });
            return { status: 'completed', detail: 'The previous ticket fields were restored.' };
          } catch (error) {
            return {
              status: 'manual_recovery',
              detail: error instanceof Error ? error.message : 'Ticket compensation failed.',
            };
          }
        },
      ),
    ],
    [
      'business.sop.create',
      adapter(
        'business.sop.create',
        async (context) => {
          const input = context.input as unknown as Parameters<
            BusinessOperationsService['createSop']
          >[2];
          const sop = await operations.createSop(context.ownerId, context.organisationId, input);
          return completed({
            sopId: sop.id,
            version: sop.version,
            title: sop.title,
            status: sop.status,
          });
        },
        async (context, result) => {
          const value = output(result);
          const sopId = string(value.sopId);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const sop = overview.sops.find((entry) => entry.id === sopId);
          const expected = {
            sopId,
            version: 1,
            title: (context.input as { title?: string }).title ?? null,
          };
          if (!sop)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The SOP could not be read back.',
              'failed',
              'Read the SOP back.',
            );
          return verified(
            expected,
            { sopId: sop.id, version: sop.version, title: sop.title, status: sop.status },
            'business-operations',
            `business-sop:${sop.id}:v${sop.version}`,
            sop.version >= 1
              ? 'The SOP exists with a persisted version.'
              : 'No SOP version was persisted.',
            sop.version >= 1 ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'business.sop.update',
      adapter(
        'business.sop.update',
        async (context) => {
          const input = context.input as { sopId: string } & Record<string, unknown>;
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const sop = overview.sops.find((entry) => entry.id === input.sopId);
          if (!sop) throw new NotFoundError('SOP not found in this organisation.');
          const { sopId, ...patch } = input;
          const updated = await operations.updateSop(context.ownerId, sopId, patch);
          return completed({
            sopId: updated.id,
            beforeVersion: sop.version,
            version: updated.version,
            title: updated.title,
            status: updated.status,
          });
        },
        async (context, result) => {
          const value = output(result);
          const sopId = string(value.sopId);
          const version = typeof value.version === 'number' ? value.version : -1;
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const sop = overview.sops.find((entry) => entry.id === sopId);
          const expected = {
            sopId,
            version,
            title: (context.input as { title?: string }).title ?? null,
          };
          if (!sop)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The revised SOP could not be read back.',
              'failed',
              'Read the revised SOP back.',
            );
          return verified(
            expected,
            { sopId: sop.id, version: sop.version, title: sop.title, status: sop.status },
            'business-operations',
            `business-sop:${sop.id}:v${sop.version}`,
            sop.version === version
              ? 'The stored version matches the revision.'
              : 'The stored version does not match the revision.',
            sop.version === version ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'business.workflow.create',
      adapter(
        'business.workflow.create',
        async (context) => {
          const input = context.input as unknown as Parameters<
            BusinessOperationsService['createWorkflow']
          >[2];
          const workflow = await operations.createWorkflow(
            context.ownerId,
            context.organisationId,
            input,
          );
          return completed({
            workflowId: workflow.id,
            name: workflow.name,
            stepCount: workflow.steps.length,
          });
        },
        async (context, result) => {
          const workflowId = string(output(result).workflowId);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const workflow = overview.workflows.find((entry) => entry.id === workflowId);
          const expected = { workflowId, name: (context.input as { name?: string }).name ?? null };
          if (!workflow)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The workflow could not be read back.',
              'failed',
              'Read the workflow back.',
            );
          return verified(
            expected,
            { workflowId: workflow.id, name: workflow.name, stepCount: workflow.steps.length },
            'business-operations',
            `business-workflow:${workflow.id}`,
            'The workflow exists with its stored steps.',
          );
        },
      ),
    ],
    [
      'business.report.generate',
      adapter(
        'business.report.generate',
        async (context) => {
          const input = context.input as unknown as Parameters<
            BusinessOperationsService['generateReport']
          >[2];
          const report = await operations.generateReport(
            context.ownerId,
            context.organisationId,
            input,
          );
          return completed({
            reportId: report.id,
            reportType: report.reportType,
            periodStart: report.periodStart,
            periodEnd: report.periodEnd,
          });
        },
        async (context, result) => {
          const reportId = string(output(result).reportId);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const report = overview.reports.find((entry) => entry.id === reportId);
          const expected = {
            reportId,
            reportType: (context.input as { reportType?: string }).reportType ?? null,
          };
          if (!report)
            return verified(
              expected,
              {},
              'business-operations',
              null,
              'The report could not be read back.',
              'failed',
              'Read the report back.',
            );
          return verified(
            expected,
            {
              reportId: report.id,
              reportType: report.reportType,
              periodStart: report.periodStart,
              periodEnd: report.periodEnd,
            },
            'business-operations',
            `business-report:${report.id}`,
            'The report exists with a stored period.',
          );
        },
      ),
    ],
    [
      'research.request.create',
      adapter(
        'research.request.create',
        async (context) => {
          const input = context.input as {
            title?: string;
            objective: string;
            mode?: 'internal' | 'hybrid';
            discoveryKind?: string;
          };
          const detail = await research.create(context.ownerId, {
            title: input.title,
            objective: input.objective,
            mode: input.mode,
            discoveryKind: input.discoveryKind as never,
            idempotencyKey: context.idempotencyKey,
          });
          return completed({ researchId: detail.id, objective: detail.objective });
        },
        async (context, result) => {
          const researchId = string(output(result).researchId);
          const detail = await research.get(context.ownerId, researchId);
          const expected = {
            researchId,
            objective: (context.input as { objective?: string }).objective ?? null,
          };
          if (!detail)
            return verified(
              expected,
              {},
              'research',
              null,
              'The research request could not be read back.',
              'failed',
              'Read the research request back.',
            );
          return verified(
            expected,
            {
              researchId: detail.id,
              objective: detail.objective,
              status: detail.status,
            },
            'research',
            `research:${detail.id}`,
            detail.objective === expected.objective
              ? 'The request exists with the expected objective.'
              : 'The stored objective does not match.',
            detail.objective === expected.objective ? 'verified' : 'failed',
          );
        },
      ),
    ],
    [
      'business.monitor.create',
      adapter(
        'business.monitor.create',
        async (context) => {
          const input = context.input as {
            workspaceId: string;
            name: string;
            monitorType: string;
            target: string;
            objective?: string;
            cadence?: 'manual' | 'daily' | 'weekly';
          };
          const workspace = (await business.overview(context.ownerId, input.workspaceId)).workspace;
          if (!workspace) throw new NotFoundError('Business intelligence workspace not found.');
          const monitor = await business.createMonitor(context.ownerId, input.workspaceId, {
            name: input.name,
            monitorType: input.monitorType as never,
            target: input.target,
            objective: input.objective,
            cadence: input.cadence,
          });
          return completed(
            {
              monitorId: monitor.id,
              workspaceId: monitor.workspaceId,
              status: monitor.status,
              researchMonitorId: monitor.researchMonitorId,
            },
            'confirmed',
            true,
          );
        },
        async (context, result) => {
          const value = output(result);
          const monitorId = string(value.monitorId);
          const workspaceId = string(value.workspaceId);
          const overview = await business.overview(context.ownerId, workspaceId);
          const monitor = overview.monitors.find((entry) => entry.id === monitorId);
          const expected = {
            monitorId,
            name: (context.input as { name?: string }).name ?? null,
            target: (context.input as { target?: string }).target ?? null,
          };
          if (!monitor)
            return verified(
              expected,
              {},
              'business-intelligence',
              null,
              'The monitor could not be read back.',
              'failed',
              'Read the monitor back.',
            );
          return verified(
            expected,
            {
              monitorId: monitor.id,
              name: monitor.name,
              target: monitor.target,
              status: monitor.status,
              researchMonitorId: monitor.researchMonitorId,
            },
            'business-intelligence',
            `business-monitor:${monitor.id}`,
            monitor.researchMonitorId
              ? 'The monitor and its research monitor exist.'
              : `The monitor is stored as ${monitor.status} with its limitation recorded.`,
          );
        },
        async (context, result) => {
          const monitorId = string(output(result).monitorId);
          try {
            const monitor = await business.controlMonitor(context.ownerId, monitorId, 'archive');
            return {
              status: monitor.status === 'archived' ? 'completed' : 'manual_recovery',
              detail:
                monitor.status === 'archived'
                  ? 'The monitor was archived.'
                  : `The monitor is ${monitor.status}; manual recovery is required.`,
            };
          } catch (error) {
            return {
              status: 'manual_recovery',
              detail: error instanceof Error ? error.message : 'Monitor compensation failed.',
            };
          }
        },
      ),
    ],
    [
      'business.summary.generate',
      adapter(
        'business.summary.generate',
        async (context) => {
          const overview = await operations.overview(context.ownerId, context.organisationId);
          return completed({
            organisation: overview.organisation?.name ?? null,
            departments: overview.departments.length,
            projects: overview.projects.length,
            openSupportTickets: overview.supportTickets.filter(
              (ticket) => !['resolved', 'closed'].includes(ticket.status),
            ).length,
            openOpportunities: overview.opportunities.filter(
              (opportunity) => !['won', 'lost'].includes(opportunity.stage),
            ).length,
            pendingApprovals: overview.approvals.length,
            reports: overview.reports.length,
            kpisAvailable: overview.kpiResults.filter((metric) => metric.available).length,
          });
        },
        async (context, result) => {
          const expected = output(result);
          const overview = await operations.overview(context.ownerId, context.organisationId);
          const observed = {
            organisation: overview.organisation?.name ?? null,
            departments: overview.departments.length,
            projects: overview.projects.length,
            openSupportTickets: overview.supportTickets.filter(
              (ticket) => !['resolved', 'closed'].includes(ticket.status),
            ).length,
            openOpportunities: overview.opportunities.filter(
              (opportunity) => !['won', 'lost'].includes(opportunity.stage),
            ).length,
            pendingApprovals: overview.approvals.length,
            reports: overview.reports.length,
            kpisAvailable: overview.kpiResults.filter((metric) => metric.available).length,
          };
          return verified(
            expected,
            observed,
            'business-operations',
            `business-summary:${context.executionId}`,
            match(expected, observed)
              ? 'The recomputed summary matches the result.'
              : 'The recomputed summary changed before verification.',
            match(expected, observed) ? 'verified' : 'failed',
            'Recompute the summary from the same stored records.',
          );
        },
      ),
    ],
  ]);
}

export function verificationRecord(
  ownerId: string,
  executionId: string,
  stepId: string,
  result: BusinessActionVerification,
  now: string,
): ExecutionVerificationRecord {
  return {
    id: randomUUID(),
    ownerId,
    executionId,
    stepId,
    status: result.status,
    method: result.method,
    expected: result.expected,
    observed: result.observed,
    sourceService: result.sourceService,
    evidenceRef: result.evidenceRef,
    detail: result.detail,
    checkedAt: now,
  };
}

export function actionFailure(error: unknown): BusinessActionExecution {
  if (error instanceof AuthorizationError)
    return {
      status: 'failed',
      errorCode: 'permission_revoked',
      detail: error.message,
      externalState: 'not_attempted',
      retryable: false,
      compensationAvailable: false,
    };
  if (error instanceof ConflictError)
    return {
      status: 'failed',
      errorCode: 'conflict',
      detail: error.message,
      externalState: 'unknown',
      retryable: false,
      compensationAvailable: false,
    };
  if (error instanceof NotFoundError) return failed('not_found', error.message, false);
  return {
    status: 'failed',
    errorCode: 'service_error',
    detail: error instanceof Error ? error.message : 'The business action failed.',
    externalState: 'unknown',
    retryable: false,
    compensationAvailable: false,
  };
}
