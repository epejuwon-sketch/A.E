export {
  operationsForService,
  WORKSPACE_OAUTH_SCOPES,
  WORKSPACE_OPERATIONS,
  WORKSPACE_SERVICES,
  workspaceOperation,
  workspaceServiceById,
} from './catalog';
export { WorkspaceError, workspaceErrorFromStatus } from './errors';
export { createWorkspaceExecutionAdapters, type WorkspaceAdapterOptions } from './execution';
export {
  createWorkspaceService,
  getWorkspaceService,
  resetWorkspaceServiceForTests,
  WORKSPACE_SERVICE_MIME,
  type WorkspaceCreateResult,
  type WorkspaceExecuteResult,
  type WorkspaceService,
  type WorkspaceServiceOptions,
} from './service';
export {
  createFetchWorkspaceTransport,
  requestGoogleJson,
  type WorkspaceRawResponse,
  type WorkspaceRequest,
  type WorkspaceTransport,
} from './transport';
export type {
  DocFormat,
  DocRange,
  DocUpdateRequest,
  DriveFile,
  DriveFileContent,
  DrivePermissionInput,
  DriveSearchInput,
  DriveSearchResult,
  DriveUpdateInput,
  DriveUploadInput,
  FormCreateInput,
  FormInfo,
  FormQuestion,
  FormResponses,
  FormSummary,
  GoogleDoc,
  PresentationInfo,
  SheetAnalysis,
  SheetMetadata,
  SheetValues,
  SheetWriteInput,
  SlideOutline,
  WorkspaceOperationResult,
  WorkspaceOperationSummary,
  WorkspaceServiceDefinition,
  WorkspaceServiceId,
  WorkspaceServiceStatus,
  WorkspaceStatus,
} from './types';

export function workspaceCapabilityContext(status: {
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
