import { NotificationStatus as PrismaNotificationStatus, type PrismaClient } from "@loan-review/db";

import type {
  LoanApplicationStatus as PrismaLoanApplicationStatus,
  NotificationType as PrismaNotificationType,
} from "@loan-review/db";
import type {
  DecisionTransition,
  DecisionTransitionResult,
  LoanApplicationRecord,
  LoanRepository,
  PendingNotification,
} from "./domain.js";

function toRecord(application: {
  id: string;
  status: PrismaLoanApplicationStatus;
  requestedAmountMinor: number;
  approvedAmountMinor: number | null;
  proposedByUserId: string | null;
  customerFullName: string;
  customerLastName: string;
  customerGender: string;
  customerTaxId: string;
  customerEmail: string;
  customerPhone: string;
  customerNationalId: string;
  monthlyIncomeMinor: number;
}): LoanApplicationRecord {
  return {
    id: application.id,
    status: application.status,
    requestedAmountMinor: application.requestedAmountMinor,
    approvedAmountMinor: application.approvedAmountMinor,
    proposedByUserId: application.proposedByUserId,
    customer: {
      fullName: application.customerFullName,
      lastName: application.customerLastName,
      gender: application.customerGender,
      taxId: application.customerTaxId,
      email: application.customerEmail,
      phone: application.customerPhone,
      nationalId: application.customerNationalId,
      monthlyIncomeMinor: application.monthlyIncomeMinor,
    },
  };
}

function toPendingNotification(notification: {
  id: string;
  applicationId: string;
  type: PrismaNotificationType;
  attempts: number;
}): PendingNotification {
  return {
    id: notification.id,
    applicationId: notification.applicationId,
    type: notification.type,
    attempts: notification.attempts,
  };
}

export class PrismaLoanRepository implements LoanRepository {
  constructor(private readonly client: PrismaClient) {}

  async findApplication(id: string): Promise<LoanApplicationRecord | null> {
    const application = await this.client.loanApplication.findUnique({ where: { id } });
    return application ? toRecord(application) : null;
  }

  async listApplications(): Promise<LoanApplicationRecord[]> {
    const applications = await this.client.loanApplication.findMany({
      orderBy: { createdAt: "desc" },
    });
    return applications.map(toRecord);
  }

  async applyDecision(input: DecisionTransition): Promise<DecisionTransitionResult> {
    return this.client.$transaction(async (tx) => {
      const updateResult = await tx.loanApplication.updateMany({
        where: {
          id: input.applicationId,
          status: input.expectedStatus as PrismaLoanApplicationStatus,
        },
        data: {
          status: input.newStatus as PrismaLoanApplicationStatus,
          approvedAmountMinor: input.approvedAmountMinor,
          proposedByUserId: input.proposedByUserId,
        },
      });

      if (updateResult.count === 0) {
        const current = await tx.loanApplication.findUnique({ where: { id: input.applicationId } });
        return {
          applied: false,
          application: current ? toRecord(current) : null,
          notificationOutboxId: null,
        };
      }

      await tx.loanDecisionAudit.create({
        data: {
          applicationId: input.applicationId,
          actorId: input.actorId,
          previousStatus: input.expectedStatus as PrismaLoanApplicationStatus,
          newStatus: input.newStatus as PrismaLoanApplicationStatus,
          approvedAmountMinor: input.approvedAmountMinor,
          reason: input.reason,
        },
      });

      let notificationOutboxId: string | null = null;
      if (input.notification) {
        const outbox = await tx.notificationOutbox.create({
          data: {
            applicationId: input.applicationId,
            type: input.notification as PrismaNotificationType,
          },
        });
        notificationOutboxId = outbox.id;
      }

      const updated = await tx.loanApplication.findUniqueOrThrow({
        where: { id: input.applicationId },
      });

      return { applied: true, application: toRecord(updated), notificationOutboxId };
    });
  }

  async getPendingNotification(id: string): Promise<PendingNotification | null> {
    const notification = await this.client.notificationOutbox.findUnique({ where: { id } });
    if (!notification || notification.status === PrismaNotificationStatus.SENT) {
      return null;
    }
    return toPendingNotification(notification);
  }

  async listPendingNotifications(): Promise<PendingNotification[]> {
    const notifications = await this.client.notificationOutbox.findMany({
      where: {
        status: { in: [PrismaNotificationStatus.PENDING, PrismaNotificationStatus.FAILED] },
      },
      orderBy: { createdAt: "asc" },
    });
    return notifications.map(toPendingNotification);
  }

  async markNotificationSent(id: string): Promise<void> {
    await this.client.notificationOutbox.update({
      where: { id },
      data: {
        status: PrismaNotificationStatus.SENT,
        sentAt: new Date(),
        attempts: { increment: 1 },
      },
    });
  }

  async markNotificationFailed(id: string, error: string): Promise<void> {
    await this.client.notificationOutbox.update({
      where: { id },
      data: {
        status: PrismaNotificationStatus.FAILED,
        lastError: error.slice(0, 1000),
        attempts: { increment: 1 },
      },
    });
  }
}
