import type {
  AppLogger,
  DecisionTransition,
  DecisionTransitionResult,
  LoanApplicationRecord,
  LoanRepository,
  PendingNotification,
  RequestContext,
  SessionUser,
} from "../../src/domain.js";
import { NotificationService } from "../../src/notification-service.js";

const seededApplication: LoanApplicationRecord = {
  id: "app-pending",
  status: "PENDING_REVIEW",
  requestedAmountMinor: 500_000,
  approvedAmountMinor: null,
  proposedByUserId: null,
  customer: {
    fullName: "Olena Kovalenko",
    lastName: "Kovalenko",
    gender: "FEMALE",
    taxId: "TAX-72419831",
    email: "olena@example.test",
    phone: "+380501234567",
    nationalId: "ID-72419831",
    monthlyIncomeMinor: 180_000,
  },
};

const seededHighValueApplication: LoanApplicationRecord = {
  id: "app-high-value",
  status: "PENDING_REVIEW",
  requestedAmountMinor: 2_000_000,
  approvedAmountMinor: null,
  proposedByUserId: null,
  customer: {
    fullName: "High Value Fixture",
    lastName: "Fixture",
    gender: "MALE",
    taxId: "TAX-HIGH-VALUE",
    email: "high-value@example.test",
    phone: "+380500000003",
    nationalId: "ID-HIGH-VALUE",
    monthlyIncomeMinor: 600_000,
  },
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

interface StoredNotification extends PendingNotification {
  status: "PENDING" | "SENT" | "FAILED";
  lastError: string | null;
}

export interface AuditEntry {
  applicationId: string;
  actorId: string;
  previousStatus: string;
  newStatus: string;
  approvedAmountMinor: number | null;
  reason: string;
}

export class InMemoryLoanRepository implements LoanRepository {
  applications = new Map<string, LoanApplicationRecord>([
    [seededApplication.id, clone(seededApplication)],
    [seededHighValueApplication.id, clone(seededHighValueApplication)],
  ]);
  audits: AuditEntry[] = [];
  notifications = new Map<string, StoredNotification>();
  private notificationSequence = 0;

  async findApplication(id: string): Promise<LoanApplicationRecord | null> {
    const application = this.applications.get(id);
    return application ? clone(application) : null;
  }

  async listApplications(): Promise<LoanApplicationRecord[]> {
    return [...this.applications.values()].map(clone);
  }

  async applyDecision(input: DecisionTransition): Promise<DecisionTransitionResult> {
    const application = this.applications.get(input.applicationId);
    if (!application || application.status !== input.expectedStatus) {
      return {
        applied: false,
        application: application ? clone(application) : null,
        notificationOutboxId: null,
      };
    }

    application.status = input.newStatus;
    application.approvedAmountMinor = input.approvedAmountMinor;
    application.proposedByUserId = input.proposedByUserId;

    this.audits.push({
      applicationId: input.applicationId,
      actorId: input.actorId,
      previousStatus: input.expectedStatus,
      newStatus: input.newStatus,
      approvedAmountMinor: input.approvedAmountMinor,
      reason: input.reason,
    });

    let notificationOutboxId: string | null = null;
    if (input.notification) {
      notificationOutboxId = `notification-${String((this.notificationSequence += 1))}`;
      this.notifications.set(notificationOutboxId, {
        id: notificationOutboxId,
        applicationId: input.applicationId,
        type: input.notification,
        attempts: 0,
        status: "PENDING",
        lastError: null,
      });
    }

    return { applied: true, application: clone(application), notificationOutboxId };
  }

  async getPendingNotification(id: string): Promise<PendingNotification | null> {
    const notification = this.notifications.get(id);
    if (!notification || notification.status === "SENT") {
      return null;
    }
    return clone({
      id: notification.id,
      applicationId: notification.applicationId,
      type: notification.type,
      attempts: notification.attempts,
    });
  }

  async listPendingNotifications(): Promise<PendingNotification[]> {
    return [...this.notifications.values()]
      .filter((notification) => notification.status !== "SENT")
      .map((notification) =>
        clone({
          id: notification.id,
          applicationId: notification.applicationId,
          type: notification.type,
          attempts: notification.attempts,
        }),
      );
  }

  async markNotificationSent(id: string): Promise<void> {
    const notification = this.notifications.get(id);
    if (!notification) return;
    notification.status = "SENT";
    notification.attempts += 1;
  }

  async markNotificationFailed(id: string, error: string): Promise<void> {
    const notification = this.notifications.get(id);
    if (!notification) return;
    notification.status = "FAILED";
    notification.lastError = error;
    notification.attempts += 1;
  }
}

export class CapturingLogger implements AppLogger {
  events: Array<{ level: "info" | "error"; context: Record<string, unknown>; message: string }> =
    [];

  info(context: Record<string, unknown>, message: string): void {
    this.events.push({ level: "info", context: clone(context), message });
  }

  error(context: Record<string, unknown>, message: string): void {
    this.events.push({ level: "error", context: clone(context), message });
  }
}

export class RecordingNotifier {
  sent: Array<{ applicationId: string; type: string }> = [];
  shouldFail = false;

  async send(notification: { applicationId: string; type: string }): Promise<void> {
    if (this.shouldFail) {
      throw new Error("Injected notifier failure");
    }
    this.sent.push(notification);
  }
}

export const underwriter: SessionUser = {
  id: "user-underwriter-1",
  name: "Ada Underwriter",
  role: "UNDERWRITER",
};

export const otherUnderwriter: SessionUser = {
  id: "user-underwriter-2",
  name: "Grace Underwriter",
  role: "UNDERWRITER",
};

export const supportAgent: SessionUser = {
  id: "user-support-1",
  name: "Sam Support",
  role: "SUPPORT",
};

export function createTestContext(
  repository = new InMemoryLoanRepository(),
  user: SessionUser | null = underwriter,
  logger = new CapturingLogger(),
  notifier = new RecordingNotifier(),
): RequestContext & { notifier: RecordingNotifier; repository: InMemoryLoanRepository } {
  return {
    repository,
    notificationService: new NotificationService(repository, notifier, logger),
    session: user ? { user } : null,
    logger,
    notifier,
  };
}

export function approvalInput(overrides: Record<string, unknown> = {}) {
  return {
    applicationId: "app-pending",
    decision: "APPROVED" as const,
    approvedAmountMinor: 400_000,
    reason: "Affordability checks passed",
    ...overrides,
  };
}
