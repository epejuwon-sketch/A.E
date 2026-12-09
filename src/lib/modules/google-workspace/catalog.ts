import type {
  WorkspaceOperationSummary,
  WorkspaceServiceDefinition,
  WorkspaceServiceId,
} from './types';

export const WORKSPACE_OAUTH_SCOPES = {
  drive: 'https://www.googleapis.com/auth/drive',
  driveFile: 'https://www.googleapis.com/auth/drive.file',
  documents: 'https://www.googleapis.com/auth/documents',
  spreadsheets: 'https://www.googleapis.com/auth/spreadsheets',
  presentations: 'https://www.googleapis.com/auth/presentations',
  formsBody: 'https://www.googleapis.com/auth/forms.body',
  formsBodyReadonly: 'https://www.googleapis.com/auth/forms.body.readonly',
  formsResponsesReadonly: 'https://www.googleapis.com/auth/forms.responses.readonly',
} as const;

export const WORKSPACE_SERVICES: readonly WorkspaceServiceDefinition[] = [
  {
    id: 'google-drive',
    name: 'Google Drive',
    scopes: [WORKSPACE_OAUTH_SCOPES.drive],
    requiredApis: ['Google Drive API'],
    documentationUrl: 'https://developers.google.com/drive/api/guides/about-sdk',
    mutatingOperations: [
      'create_folder',
      'upload',
      'rename',
      'move',
      'update',
      'share',
      'trash',
      'restore',
    ],
    readOperations: ['search', 'metadata', 'content'],
    limitations: [
      'The broad Drive scope is required to search and organise owner files beyond those A E creates.',
      'A E never permanently deletes files; trash and restore are used instead.',
      'Public link sharing is deliberately unsupported.',
    ],
  },
  {
    id: 'google-docs',
    name: 'Google Docs',
    scopes: [WORKSPACE_OAUTH_SCOPES.documents, WORKSPACE_OAUTH_SCOPES.driveFile],
    requiredApis: ['Google Docs API', 'Google Drive API'],
    documentationUrl: 'https://developers.google.com/docs/api',
    mutatingOperations: ['create', 'append_section', 'replace_text', 'format', 'rename', 'move'],
    readOperations: ['read'],
    limitations: [
      'A E creates private documents owned by the connected account unless the owner later shares them.',
      'Formatting is limited to documented text, paragraph, list and table operations.',
    ],
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    scopes: [WORKSPACE_OAUTH_SCOPES.spreadsheets, WORKSPACE_OAUTH_SCOPES.driveFile],
    requiredApis: ['Google Sheets API', 'Google Drive API'],
    documentationUrl: 'https://developers.google.com/sheets/api',
    mutatingOperations: [
      'create',
      'write',
      'append',
      'add_sheet',
      'rename_sheet',
      'format',
      'sort',
    ],
    readOperations: ['metadata', 'read', 'analyze', 'export'],
    limitations: [
      'Calculated formula values are reported only when Google returns them; A E does not evaluate formulas itself.',
      'Broad range writes require approval before execution.',
    ],
  },
  {
    id: 'google-slides',
    name: 'Google Slides',
    scopes: [WORKSPACE_OAUTH_SCOPES.presentations, WORKSPACE_OAUTH_SCOPES.driveFile],
    requiredApis: ['Google Slides API', 'Google Drive API'],
    documentationUrl: 'https://developers.google.com/slides/api',
    mutatingOperations: [
      'create',
      'add_slide',
      'update_text',
      'insert_text_box',
      'insert_image',
      'reorder',
    ],
    readOperations: ['read'],
    limitations: [
      'A E uses supported predefined layouts and explicit text boxes; it does not claim pixel-perfect design.',
      'Image insertion accepts HTTPS URLs only and does not upload image bytes.',
    ],
  },
  {
    id: 'google-forms',
    name: 'Google Forms',
    scopes: [
      WORKSPACE_OAUTH_SCOPES.formsBody,
      WORKSPACE_OAUTH_SCOPES.formsBodyReadonly,
      WORKSPACE_OAUTH_SCOPES.formsResponsesReadonly,
      WORKSPACE_OAUTH_SCOPES.driveFile,
    ],
    requiredApis: ['Google Forms API', 'Google Drive API'],
    documentationUrl: 'https://developers.google.com/forms/api',
    mutatingOperations: ['create', 'update_info', 'add_question', 'update_question'],
    readOperations: ['read', 'responses', 'summarize'],
    limitations: [
      'Question types are limited to short answer, paragraph, multiple choice, checkbox and dropdown.',
      'Respondent email addresses are not returned or exposed.',
      'A E does not distribute forms or require owner approval before any external publication.',
    ],
  },
];

export function workspaceServiceById(id: string): WorkspaceServiceDefinition | null {
  return WORKSPACE_SERVICES.find((service) => service.id === id) ?? null;
}

export const WORKSPACE_OPERATIONS: readonly WorkspaceOperationSummary[] = [
  {
    operation: 'google.drive.search',
    serviceId: 'google-drive',
    mutating: false,
    approvalRequired: false,
    description: 'Search owner-authorised Drive files with bounded pagination.',
  },
  {
    operation: 'google.drive.upload',
    serviceId: 'google-drive',
    mutating: true,
    approvalRequired: true,
    description: 'Upload a supported file with a bounded size and MIME validation.',
  },
  {
    operation: 'google.drive.organise',
    serviceId: 'google-drive',
    mutating: true,
    approvalRequired: true,
    description: 'Create folders, rename, move, share, trash or restore Drive files.',
  },
  {
    operation: 'google.docs.create',
    serviceId: 'google-docs',
    mutating: true,
    approvalRequired: true,
    description: 'Create a private Google Doc from an approved title and body.',
  },
  {
    operation: 'google.docs.update',
    serviceId: 'google-docs',
    mutating: true,
    approvalRequired: true,
    description: 'Append, replace, format, add lists or tables in a Google Doc.',
  },
  {
    operation: 'google.docs.read',
    serviceId: 'google-docs',
    mutating: false,
    approvalRequired: false,
    description: 'Read a Google Doc title, text and revision.',
  },
  {
    operation: 'google.sheets.read',
    serviceId: 'google-sheets',
    mutating: false,
    approvalRequired: false,
    description: 'Read sheet metadata, values, formulas and a bounded analysis.',
  },
  {
    operation: 'google.sheets.update',
    serviceId: 'google-sheets',
    mutating: true,
    approvalRequired: true,
    description: 'Create sheets and write, append, format or sort bounded ranges.',
  },
  {
    operation: 'google.slides.create',
    serviceId: 'google-slides',
    mutating: true,
    approvalRequired: true,
    description: 'Create a Google Slides presentation from a structured outline.',
  },
  {
    operation: 'google.slides.update',
    serviceId: 'google-slides',
    mutating: true,
    approvalRequired: true,
    description: 'Add slides, text boxes, images or reorder slides.',
  },
  {
    operation: 'google.forms.create',
    serviceId: 'google-forms',
    mutating: true,
    approvalRequired: true,
    description: 'Create a Google Form with supported question types.',
  },
  {
    operation: 'google.forms.update',
    serviceId: 'google-forms',
    mutating: true,
    approvalRequired: true,
    description: 'Update form information or supported questions.',
  },
  {
    operation: 'google.forms.responses',
    serviceId: 'google-forms',
    mutating: false,
    approvalRequired: false,
    description: 'Retrieve and summarise authorised form responses without respondent identity.',
  },
  {
    operation: 'google.workspace.verify',
    serviceId: 'google-drive',
    mutating: false,
    approvalRequired: false,
    description: 'Verify the connected Google services with real API calls.',
  },
];

export function workspaceOperation(operation: string): WorkspaceOperationSummary | null {
  return WORKSPACE_OPERATIONS.find((entry) => entry.operation === operation) ?? null;
}

export function operationsForService(serviceId: WorkspaceServiceId): string[] {
  return WORKSPACE_OPERATIONS.filter((entry) => entry.serviceId === serviceId).map(
    (entry) => entry.operation,
  );
}
