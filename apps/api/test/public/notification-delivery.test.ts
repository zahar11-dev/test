import { describe, expect, it } from "vitest";

import { NotificationService } from "../../src/notification-service.js";
import { appRouter } from "../../src/router.js";
import {
  approvalInput,
  CapturingLogger,
  createTestContext,
  InMemoryLoanRepository,
  RecordingNotifier,
} from "../support/in-memory-repository.js";

describe("notification delivery", () => {
  it("does not fail the decision when notification delivery fails", async () => {
    const repository = new InMemoryLoanRepository();
    const ctx = createTestContext(repository);
    ctx.notifier.shouldFail = true;
    const caller = appRouter.createCaller(ctx);

    const result = await caller.loanApplications.decide(approvalInput());

    expect(result.status).toBe("APPROVED");
    expect(repository.audits).toHaveLength(1);
    expect(ctx.notifier.sent).toHaveLength(0);
  });

  it("marks a failed outbox row FAILED and a later flush can retry it", async () => {
    const repository = new InMemoryLoanRepository();
    const failingNotifier = new RecordingNotifier();
    failingNotifier.shouldFail = true;
    const logger = new CapturingLogger();
    const service = new NotificationService(repository, failingNotifier, logger);

    const { notificationOutboxId } = await repository.applyDecision({
      applicationId: "app-pending",
      actorId: "user-underwriter-1",
      expectedStatus: "PENDING_REVIEW",
      newStatus: "APPROVED",
      approvedAmountMinor: 400_000,
      proposedByUserId: null,
      reason: "Affordability checks passed",
      notification: "APPROVED",
    });

    await service.deliver(notificationOutboxId);

    const failed = await repository.listPendingNotifications();
    expect(failed).toHaveLength(1);
    expect(failed[0]?.attempts).toBe(1);
    expect(logger.events.some((event) => event.level === "error")).toBe(true);

    failingNotifier.shouldFail = false;
    await service.flushPending();

    expect(await repository.listPendingNotifications()).toHaveLength(0);
    expect(failingNotifier.sent).toContainEqual({ applicationId: "app-pending", type: "APPROVED" });
  });
});
