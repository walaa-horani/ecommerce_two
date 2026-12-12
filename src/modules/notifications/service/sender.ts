import { logger } from "@/shared/logger";

export type Message = { to: string; kind: string; orderId: string };

export interface NotificationSender {
  readonly channel: string;
  send(message: Message): Promise<void>;
}

function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 1)}***@${domain}`;
}

/** Mock email channel: logs a masked line instead of sending. */
export class LogEmailSender implements NotificationSender {
  readonly channel = "email";
  sent = 0;
  async send(message: Message): Promise<void> {
    this.sent += 1;
    logger.info("notification.sent", { channel: this.channel, kind: message.kind, orderId: message.orderId, recipient: maskEmail(message.to) });
  }
}

let sender: NotificationSender = new LogEmailSender();
export const getSender = () => sender;
export function setSender(next: NotificationSender): void {
  sender = next;
}
