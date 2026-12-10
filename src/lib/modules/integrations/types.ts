export type IntegrationCategory =
  | 'workspace'
  | 'research'
  | 'creation'
  | 'development'
  | 'communication'
  | 'administration'
  | 'digital';

export type IntegrationStatus = 'available' | 'planned' | 'unconfigured' | 'configured_unverified';

export type IntegrationAuth = 'oauth2' | 'api_key' | 'none';

export interface IntegrationEntry {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  status: IntegrationStatus;
  auth: IntegrationAuth;
  /** What the user can expect today. Never describes unimplemented work as done. */
  availabilityNote: string;
}
