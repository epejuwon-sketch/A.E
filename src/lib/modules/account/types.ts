export const OWNER_ID = 'owner';

export type OwnerAccountStatus = 'pending_enrollment' | 'active' | 'suspended';
export type OwnerRole = 'owner';
export type DateFormat = 'auto' | 'iso' | 'dmy' | 'mdy';
export type TimeFormat = 'auto' | '12h' | '24h';

export interface NotificationPreferences {
  securityAlerts: boolean;
  taskCompletion: boolean;
  productUpdates: boolean;
  weeklyDigest: boolean;
}

export interface SecurityPreferences {
  signOutOtherSessionsOnPasswordChange: boolean;
  requireReauthenticationForSensitiveChanges: boolean;
  recoveryDeliveryConfigured: boolean;
}

export interface OwnerProfileRecord {
  ownerId: string;
  username: string;
  usernameNormalized: string;
  email: string;
  emailNormalized: string;
  displayName: string;
  preferredName: string | null;
  avatarDataUrl: string | null;
  timeZone: string;
  language: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  notificationPreferences: NotificationPreferences;
  securityPreferences: SecurityPreferences;
  passwordHash: string | null;
  role: OwnerRole;
  status: OwnerAccountStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
}

export interface OwnerProfile {
  ownerId: string;
  username: string;
  email: string;
  displayName: string;
  preferredName: string | null;
  avatarDataUrl: string | null;
  timeZone: string;
  language: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  notificationPreferences: NotificationPreferences;
  securityPreferences: SecurityPreferences;
  role: OwnerRole;
  status: OwnerAccountStatus;
  hasPassword: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
}

export interface OwnerProfileUpdate {
  username?: string;
  email?: string;
  displayName?: string;
  preferredName?: string | null;
  avatarDataUrl?: string | null;
  timeZone?: string;
  language?: string;
  dateFormat?: DateFormat;
  timeFormat?: TimeFormat;
  notificationPreferences?: Partial<NotificationPreferences>;
  securityPreferences?: Partial<SecurityPreferences>;
  currentPassword?: string;
}

export interface AccountEvent {
  id: string;
  eventType: string;
  outcome: 'success' | 'failure' | 'denied' | 'info';
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface OwnerSessionView {
  id: string;
  role: 'member' | 'admin';
  authMethod: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  current: boolean;
}

export interface OwnerBootstrapStatus {
  ownerExists: boolean;
  status: OwnerAccountStatus | null;
  enrollmentRequired: boolean;
  bootstrapTokenConfigured: boolean;
  usernamePrefill: string | null;
  emailPrefill: string | null;
  displayNamePrefill: string | null;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  securityAlerts: true,
  taskCompletion: true,
  productUpdates: false,
  weeklyDigest: false,
};

export const DEFAULT_SECURITY_PREFERENCES: SecurityPreferences = {
  signOutOtherSessionsOnPasswordChange: true,
  requireReauthenticationForSensitiveChanges: true,
  recoveryDeliveryConfigured: false,
};
