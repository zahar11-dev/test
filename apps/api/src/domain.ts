import type { LoanNotificationType } from "./notifier.js";

export type UserRole = "UNDERWRITER" | "SUPPORT";
export type LoanApplicationStatus =
  | "PENDING_REVIEW"
  | "PENDING_CONFIRMATION"
  | "APPROVED"
  | "REJECTED";

export interface SessionUser {
  id: string;
  name: string;
  role: UserRole;
}

export interface LoanApplicationRecord {
  id: string;
  status: LoanApplicationStatus;
  requestedAmountMinor: number;
  approvedAmountMinor: number | null;
  proposedByUserId: string | null;
  customer: {
    fullName: string;
    lastName: string;
    gender: string;
    taxId: string;
    email: string;
    phone: string;
    nationalId: string;
    monthlyIncomeMinor: number;
  };
}

export interface LoanApplicationView {
  id: string;
  status: LoanApplicationStatus;
  requestedAmountMinor: number;
  approvedAmountMinor: number | null;
  proposedByUserId: string | null;
  customer: {
    fullName: string;
    lastName: string;
    gender: string;
    taxId: string;
    email: string;
  };
}

/**
 * A single atomic state transition. `expectedStatus` is the status the caller
 * observed and validated business rules against; the repository re-checks it
 * as part of one conditional update so a concurrent decision on the same
 * application cannot silently double-apply (see PrismaLoanRepository.applyDecision).
 */
export interface DecisionTransition {
  applicationId: string;
  actorId: string;
  expectedStatus: LoanApplicationStatus;
  newStatus: LoanApplicationStatus;
  approvedAmountMinor: number | null;
  proposedByUserId: string | null;
  reason: string;
  notification: LoanNotificationType | null;
}

export interface DecisionTransitionResult {
  /** false means the application's status no longer matched `expectedStatus`. */
  applied: boolean;
  application: LoanApplicationRecord | null;
  notificationOutboxId: string | null;
}

export interface PendingNotification {
  id: string;
  applicationId: string;
  type: LoanNotificationType;
  attempts: number;
}

export interface LoanRepository {
  findApplication(id: string): Promise<LoanApplicationRecord | null>;
  listApplications(): Promise<LoanApplicationRecord[]>;
  applyDecision(input: DecisionTransition): Promise<DecisionTransitionResult>;
  getPendingNotification(id: string): Promise<PendingNotification | null>;
  listPendingNotifications(): Promise<PendingNotification[]>;
  markNotificationSent(id: string): Promise<void>;
  markNotificationFailed(id: string, error: string): Promise<void>;
}

export interface NotificationDeliveryService {
  deliver(outboxId: string | null): Promise<void>;
  flushPending(): Promise<void>;
}

export interface AppLogger {
  info(context: Record<string, unknown>, message: string): void;
  error(context: Record<string, unknown>, message: string): void;
}

export interface RequestContext {
  repository: LoanRepository;
  notificationService: NotificationDeliveryService;
  session: { user: SessionUser } | null;
  logger: AppLogger;
}
