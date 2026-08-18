import type {
  AppLogger,
  LoanRepository,
  NotificationDeliveryService,
  PendingNotification,
} from "./domain.js";
import type { LoanNotifier } from "./notifier.js";

/**
 * Delivery is best-effort and happens after the decision transaction that
 * enqueued the outbox row has already committed, so a decision is never lost
 * even if delivery fails or the process crashes before attempting it. A row
 * left PENDING or FAILED needs `flushPending` invoked by a scheduled sweeper
 * to be retried; no such scheduler is wired up here (out of scope per TASK.md).
 */
export class NotificationService implements NotificationDeliveryService {
  constructor(
    private readonly repository: LoanRepository,
    private readonly notifier: LoanNotifier,
    private readonly logger: AppLogger,
  ) {}

  async deliver(outboxId: string | null): Promise<void> {
    if (!outboxId) {
      return;
    }
    const notification = await this.repository.getPendingNotification(outboxId);
    if (!notification) {
      return;
    }
    await this.attempt(notification);
  }

  async flushPending(): Promise<void> {
    const pending = await this.repository.listPendingNotifications();
    for (const notification of pending) {
      await this.attempt(notification);
    }
  }

  private async attempt(notification: PendingNotification): Promise<void> {
    try {
      await this.notifier.send({
        applicationId: notification.applicationId,
        type: notification.type,
      });
      await this.repository.markNotificationSent(notification.id);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Unknown notification delivery error";
      this.logger.error(
        {
          outboxId: notification.id,
          applicationId: notification.applicationId,
          type: notification.type,
          attempts: notification.attempts + 1,
        },
        `Notification delivery failed: ${message}`,
      );
      await this.repository.markNotificationFailed(notification.id, message);
    }
  }
}
