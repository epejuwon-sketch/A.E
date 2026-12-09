export type WorkspaceServiceId =
  'google-drive' | 'google-docs' | 'google-sheets' | 'google-slides' | 'google-forms';

export interface WorkspaceServiceDefinition {
  id: WorkspaceServiceId;
  name: string;
  scopes: readonly string[];
  requiredApis: readonly string[];
  documentationUrl: string;
  mutatingOperations: readonly string[];
  readOperations: readonly string[];
  limitations: readonly string[];
}

export interface WorkspaceServiceStatus extends WorkspaceServiceDefinition {
  connectionState: string;
  verified: boolean;
  verifiedAt: string | null;
  missingScopes: readonly string[];
  runtimeAvailability: 'ready' | 'blocked' | 'unavailable';
  detail: string;
}

export interface WorkspaceStatus {
  account: {
    connected: boolean;
    email: string | null;
    expired: boolean;
    revoked: boolean;
  };
  services: WorkspaceServiceStatus[];
  legacyDrive: {
    present: boolean;
    state: string;
    detail: string;
    usedAsFallback: boolean;
  };
  readyOperations: readonly string[];
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
  createdTime: string | null;
  size: number | null;
  md5Checksum: string | null;
  webViewLink: string | null;
  parents: readonly string[];
  trashed: boolean;
  shared: boolean;
  owners: readonly { displayName: string | null; emailAddress: string | null }[];
  capabilities: {
    canEdit: boolean;
    canShare: boolean;
    canDownload: boolean;
  };
}

export interface DriveSearchInput {
  query?: string;
  nameContains?: string;
  mimeType?: string;
  folderId?: string;
  fullText?: string;
  modifiedAfter?: string;
  pageSize?: number;
  pageToken?: string;
  includeTrashed?: boolean;
}

export interface DriveSearchResult {
  files: DriveFile[];
  nextPageToken: string | null;
  query: string;
}

export interface DriveFileContent {
  bytes: Uint8Array;
  mimeType: string;
  name: string | null;
  truncated: boolean;
}

export interface DriveUploadInput {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  parentId?: string | null;
  description?: string | null;
}

export interface DriveUpdateInput {
  fileId: string;
  name?: string;
  description?: string | null;
  starred?: boolean;
  addParents?: readonly string[];
  removeParents?: readonly string[];
  appProperties?: Record<string, string>;
}

export interface DrivePermissionInput {
  fileId: string;
  role: 'reader' | 'commenter' | 'writer';
  type: 'user' | 'group' | 'domain';
  emailAddress?: string;
  domain?: string;
  sendNotificationEmail?: boolean;
}

export interface DocRange {
  startIndex: number;
  endIndex: number;
}

export interface DocFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSizePt?: number;
  foregroundColor?: string;
  namedStyle?: 'NORMAL_TEXT' | 'TITLE' | 'SUBTITLE' | 'HEADING_1' | 'HEADING_2' | 'HEADING_3';
}

export type DocUpdateRequest =
  | { type: 'appendText'; text: string }
  | { type: 'insertText'; text: string; index?: number }
  | { type: 'replaceText'; find: string; replace: string; matchCase?: boolean }
  | { type: 'format'; range: DocRange; format: DocFormat }
  | { type: 'createList'; range: DocRange }
  | { type: 'insertTable'; rows: number; columns: number; index?: number };

export interface GoogleDoc {
  documentId: string;
  title: string;
  revisionId: string | null;
  text: string;
  documentUrl: string;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: {
    sheetId: number;
    title: string;
    index: number;
    rowCount: number;
    columnCount: number;
  }[];
}

export interface SheetValues {
  range: string;
  majorDimension: string;
  values: string[][];
  formulas: string[][] | null;
  calculated: string[][] | null;
}

export interface SheetWriteInput {
  spreadsheetId: string;
  range: string;
  values: (string | number | boolean | null)[][];
  valueInputOption?: 'RAW' | 'USER_ENTERED';
}

export interface SheetAnalysis {
  spreadsheetId: string;
  title: string;
  sheet: string;
  rows: number;
  columns: number;
  nonEmptyCells: number;
  emptyCells: number;
  formulaCells: number;
  numericColumns: {
    column: string;
    count: number;
    sum: number;
    min: number;
    max: number;
    average: number;
  }[];
  notes: string[];
}

export interface SlideOutline {
  title: string;
  subtitle?: string;
  slides: {
    title: string;
    bullets?: string[];
    body?: string;
    imageUrl?: string;
  }[];
}

export interface PresentationInfo {
  presentationId: string;
  title: string;
  presentationUrl: string;
  slideCount: number;
  revisionId: string | null;
}

export interface FormQuestion {
  title: string;
  type: 'short_answer' | 'paragraph' | 'multiple_choice' | 'checkbox' | 'dropdown';
  required?: boolean;
  options?: string[];
}

export interface FormCreateInput {
  title: string;
  description?: string;
  questions: FormQuestion[];
  parentId?: string | null;
}

export interface FormInfo {
  formId: string;
  title: string;
  description: string | null;
  documentTitle: string | null;
  responderUri: string;
  editUrl: string;
  itemCount: number;
  revisionId: string | null;
}

export interface FormResponses {
  formId: string;
  responses: {
    responseId: string;
    lastSubmittedTime: string;
    answers: { questionId: string; questionTitle: string; values: string[] }[];
  }[];
  nextPageToken: string | null;
  count: number;
}

export interface FormSummary {
  formId: string;
  title: string;
  responseCount: number;
  questions: {
    questionId: string;
    title: string;
    answered: number;
    unanswered: number;
    choiceCounts: Record<string, number> | null;
  }[];
  notes: string[];
}

export interface WorkspaceOperationSummary {
  operation: string;
  serviceId: WorkspaceServiceId;
  mutating: boolean;
  approvalRequired: boolean;
  description: string;
}

export interface WorkspaceOperationResult {
  operation: string;
  serviceId: WorkspaceServiceId;
  status: 'completed';
  verified: boolean;
  resourceId: string | null;
  resourceUrl: string | null;
  detail: string;
  output: Record<string, unknown>;
}
