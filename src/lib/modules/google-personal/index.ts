export {
  operationsForPersonalService,
  personalOperation,
  personalServiceById,
  PERSONAL_OAUTH_SCOPES,
  PERSONAL_OPERATIONS,
  PERSONAL_SERVICES,
} from './catalog';
export { createPersonalExecutionAdapters, type PersonalAdapterOptions } from './execution';
export {
  createPersonalService,
  getPersonalService,
  resetPersonalServiceForTests,
  type PersonalCreateResult,
  type PersonalService,
  type PersonalServiceOptions,
} from './service';
export { classifyAttachmentSignature, isEmailAddress } from './mime';
export type {
  BriefingSourceState,
  CalendarAttendee,
  CalendarAvailability,
  CalendarBusyPeriod,
  CalendarEvent,
  CalendarEventInput,
  CalendarEventListResult,
  CalendarEventTime,
  CalendarReminder,
  CalendarSummary,
  CalendarUpdateInput,
  ContactInput,
  ContactPerson,
  ContactSearchResult,
  ContactUpdateInput,
  DailyBriefing,
  EmailAttachmentInput,
  GmailAttachment,
  GmailAttachmentDownload,
  GmailDraft,
  GmailDraftInput,
  GmailLabel,
  GmailMailboxStats,
  GmailMessage,
  GmailMessageHeaders,
  GmailOrganiseInput,
  GmailSearchInput,
  GmailSearchResult,
  GmailSendInput,
  GmailThread,
  GmailThreadListResult,
  GoogleTask,
  MeetingBriefing,
  PersonalOperationResult,
  PersonalOperationSummary,
  PersonalServiceDefinition,
  PersonalServiceId,
  PersonalServiceStatus,
  PersonalStatus,
  TaskCreateInput,
  TaskListSummary,
  TaskUpdateInput,
} from './types';

export function personalCapabilityContext(status: {
  services: { id: string; runtimeAvailability: string; verified: boolean }[];
}): { readyServiceIds: string[]; verifiedServiceIds: string[] } {
  return {
    readyServiceIds: status.services
      .filter((service) => service.runtimeAvailability === 'ready')
      .map((service) => service.id),
    verifiedServiceIds: status.services
      .filter((service) => service.verified)
      .map((service) => service.id),
  };
}
