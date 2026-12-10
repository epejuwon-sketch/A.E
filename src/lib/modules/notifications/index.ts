export { registerNotificationEventBridge, type NotificationBridgeOptions } from './bridge';
export {
  getEmailNotificationAdapter,
  type EmailNotificationAdapter,
  type EmailNotificationMessage,
} from './email';
export { createNotificationRepository, type NotificationRepositoryOptions } from './repository';
export {
  createNotificationService,
  getNotificationService,
  resetNotificationServiceForTests,
  type NotificationCreateResult,
  type NotificationService,
  type NotificationServiceOptions,
} from './service';
export * from './types';
