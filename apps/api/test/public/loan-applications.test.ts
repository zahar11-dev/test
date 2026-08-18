import { describe, expect, it } from "vitest";

import { appRouter } from "../../src/router.js";
import {
  approvalInput,
  createTestContext,
  InMemoryLoanRepository,
  supportAgent,
} from "../support/in-memory-repository.js";

describe("loan application public examples", () => {
  it("returns the seeded pending application for review", async () => {
    const caller = appRouter.createCaller(createTestContext());

    const result = await caller.loanApplications.getForReview({ applicationId: "app-pending" });

    expect(result).toMatchObject({
      id: "app-pending",
      status: "PENDING_REVIEW",
      requestedAmountMinor: 500_000,
      customer: { fullName: "Olena Kovalenko" },
    });
    expect(result.customer).not.toHaveProperty("nationalId");
  });

  it("approves an eligible application", async () => {
    const repository = new InMemoryLoanRepository();
    const caller = appRouter.createCaller(createTestContext(repository));

    const result = await caller.loanApplications.decide(approvalInput());

    expect(result).toMatchObject({
      applicationId: "app-pending",
      status: "APPROVED",
      approvedAmountMinor: 400_000,
    });
    expect(repository.audits).toHaveLength(1);
  });

  it("rejects an application without an approved amount", async () => {
    const repository = new InMemoryLoanRepository();
    const caller = appRouter.createCaller(createTestContext(repository));

    const result = await caller.loanApplications.decide({
      applicationId: "app-pending",
      decision: "REJECTED",
      reason: "The submitted income cannot be verified",
    });

    expect(result.status).toBe("REJECTED");
    expect(result.approvedAmountMinor).toBeNull();
  });

  it("rejects an obviously empty reason at the input boundary", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide(approvalInput({ reason: "" })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects a whitespace-only reason", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide(approvalInput({ reason: "   " })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("requires authentication to record a decision", async () => {
    const caller = appRouter.createCaller(createTestContext(new InMemoryLoanRepository(), null));

    await expect(caller.loanApplications.decide(approvalInput())).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("forbids a SUPPORT session from recording a decision", async () => {
    const caller = appRouter.createCaller(
      createTestContext(new InMemoryLoanRepository(), supportAgent),
    );

    await expect(caller.loanApplications.decide(approvalInput())).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects an approved amount greater than the requested amount", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide(approvalInput({ approvedAmountMinor: 999_999_999 })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects a non-integer or non-positive approved amount at the input boundary", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide(approvalInput({ approvedAmountMinor: 100.5 })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      caller.loanApplications.decide(approvalInput({ approvedAmountMinor: -100 })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      caller.loanApplications.decide(approvalInput({ approvedAmountMinor: 0 })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects a rejection that carries an approved amount", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide({
        applicationId: "app-pending",
        decision: "REJECTED",
        approvedAmountMinor: 100,
        reason: "Should not be allowed",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses to decide an application that is already terminal", async () => {
    const repository = new InMemoryLoanRepository();
    const caller = appRouter.createCaller(createTestContext(repository));

    await caller.loanApplications.decide(approvalInput());

    await expect(caller.loanApplications.decide(approvalInput())).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("returns NOT_FOUND for an unknown application", async () => {
    const caller = appRouter.createCaller(createTestContext());

    await expect(
      caller.loanApplications.decide(approvalInput({ applicationId: "does-not-exist" })),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
