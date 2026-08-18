import { describe, expect, it } from "vitest";

import { appRouter } from "../../src/router.js";
import {
  createTestContext,
  InMemoryLoanRepository,
  otherUnderwriter,
} from "../support/in-memory-repository.js";

const HIGH_VALUE_APPLICATION_ID = "app-high-value";

function highValueApprovalInput(overrides: Record<string, unknown> = {}) {
  return {
    applicationId: HIGH_VALUE_APPLICATION_ID,
    decision: "APPROVED" as const,
    approvedAmountMinor: 1_500_000,
    reason: "Strong affordability profile",
    ...overrides,
  };
}

describe("high-value confirmation workflow", () => {
  it("proposes rather than finalizes an approval above the threshold", async () => {
    const repository = new InMemoryLoanRepository();
    const ctx = createTestContext(repository);
    const caller = appRouter.createCaller(ctx);

    const result = await caller.loanApplications.decide(highValueApprovalInput());

    expect(result).toMatchObject({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      status: "PENDING_CONFIRMATION",
      approvedAmountMinor: 1_500_000,
    });

    const stored = await repository.findApplication(HIGH_VALUE_APPLICATION_ID);
    expect(stored?.proposedByUserId).toBe("user-underwriter-1");
    expect(ctx.notifier.sent).toContainEqual({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      type: "APPROVAL_PROPOSED",
    });
  });

  it("finalizes an approval exactly at the threshold immediately", async () => {
    const repository = new InMemoryLoanRepository();
    const caller = appRouter.createCaller(createTestContext(repository));

    const result = await caller.loanApplications.decide(
      highValueApprovalInput({ approvedAmountMinor: 1_000_000 }),
    );

    expect(result.status).toBe("APPROVED");
  });

  it("lets a different underwriter confirm a proposed approval, preserving the amount", async () => {
    const repository = new InMemoryLoanRepository();
    const proposerCtx = createTestContext(repository);
    await appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput());

    const confirmerCtx = createTestContext(repository, otherUnderwriter);
    const result = await appRouter.createCaller(confirmerCtx).loanApplications.confirm({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      reason: "Independently verified affordability",
    });

    expect(result).toMatchObject({ status: "APPROVED", approvedAmountMinor: 1_500_000 });
    expect(confirmerCtx.notifier.sent).toContainEqual({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      type: "APPROVED",
    });
  });

  it("forbids the proposing underwriter from confirming their own proposal", async () => {
    const repository = new InMemoryLoanRepository();
    const proposerCtx = createTestContext(repository);
    await appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput());

    await expect(
      appRouter.createCaller(proposerCtx).loanApplications.confirm({
        applicationId: HIGH_VALUE_APPLICATION_ID,
        reason: "Trying to confirm my own proposal",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses to confirm an application that is not awaiting confirmation", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.confirm({ applicationId: "app-pending", reason: "Not proposed yet" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("cannot be approved a second time through decide once pending confirmation", async () => {
    const repository = new InMemoryLoanRepository();
    const proposerCtx = createTestContext(repository);
    await appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput());

    await expect(
      appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput()),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("allows rejection from PENDING_CONFIRMATION by the original approver, clearing the amount", async () => {
    const repository = new InMemoryLoanRepository();
    const proposerCtx = createTestContext(repository);
    await appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput());

    const result = await appRouter.createCaller(proposerCtx).loanApplications.decide({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      decision: "REJECTED",
      reason: "New adverse information surfaced",
    });

    expect(result).toMatchObject({ status: "REJECTED", approvedAmountMinor: null });
    expect(repository.audits).toHaveLength(2);
    expect(proposerCtx.notifier.sent).toContainEqual({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      type: "REJECTED",
    });
  });

  it("refuses a second decision once an application reaches a terminal state via confirmation", async () => {
    const repository = new InMemoryLoanRepository();
    const proposerCtx = createTestContext(repository);
    await appRouter.createCaller(proposerCtx).loanApplications.decide(highValueApprovalInput());

    const confirmerCtx = createTestContext(repository, otherUnderwriter);
    await appRouter.createCaller(confirmerCtx).loanApplications.confirm({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      reason: "Confirmed",
    });

    await expect(
      appRouter.createCaller(confirmerCtx).loanApplications.confirm({
        applicationId: HIGH_VALUE_APPLICATION_ID,
        reason: "Trying again",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("does not let a second concurrent decision apply once the first has changed the status", async () => {
    // Simulates two racing requests observing the same PENDING_REVIEW snapshot: the
    // repository's conditional update guarantees only the first write is applied.
    const repository = new InMemoryLoanRepository();
    const first = await repository.applyDecision({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      actorId: "user-underwriter-1",
      expectedStatus: "PENDING_REVIEW",
      newStatus: "PENDING_CONFIRMATION",
      approvedAmountMinor: 1_500_000,
      proposedByUserId: "user-underwriter-1",
      reason: "First writer",
      notification: "APPROVAL_PROPOSED",
    });
    const second = await repository.applyDecision({
      applicationId: HIGH_VALUE_APPLICATION_ID,
      actorId: "user-underwriter-2",
      expectedStatus: "PENDING_REVIEW",
      newStatus: "REJECTED",
      approvedAmountMinor: null,
      proposedByUserId: null,
      reason: "Second writer racing the first",
      notification: "REJECTED",
    });

    expect(first.applied).toBe(true);
    expect(second.applied).toBe(false);
    expect(repository.audits).toHaveLength(1);
  });
});
