// Public API of the notifications module.
export { handleNotificationEvent } from "./handlers/notificationHandlers";
export { LogEmailSender, setSender } from "./service/sender";
export type { NotificationSender } from "./service/sender";
export { countFor as countSentNotifications } from "./repository/notificationRepository";
