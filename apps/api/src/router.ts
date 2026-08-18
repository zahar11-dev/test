import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { z } from "zod";

import type { LoanApplicationRecord, LoanApplicationView, RequestContext } from "./domain.js";

const t = initTRPC.context<RequestContext>().create({ transformer: superjson });

const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  return next({ ctx: { ...ctx, session: ctx.session } });
});

export const underwriterProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (ctx.session.user.role !== "UNDERWRITER") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only underwriters may record loan decisions",
    });
  }
  return next({ ctx });
});

/** An approval proposed above this threshold requires independent confirmation. */
export const HIGH_VALUE_THRESHOLD_MINOR = 1_000_000;

const reasonSchema = z.string().trim().min(1, "A reason is required");

export const decideLoanApplicationSchema = z.object({
  applicationId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  approvedAmountMinor: z.number().int().positive().optional(),
  reason: reasonSchema,
});

export const confirmLoanApplicationSchema = z.object({
  applicationId: z.string().min(1),
  reason: reasonSchema,
});

function toView(application: LoanApplicationRecord): LoanApplicationView {
  return {
    id: application.id,
    status: application.status,
    requestedAmountMinor: application.requestedAmountMinor,
    approvedAmountMinor: application.approvedAmountMinor,
    proposedByUserId: application.proposedByUserId,
    customer: {
      fullName: application.customer.fullName,
      lastName: application.customer.lastName,
      gender: application.customer.gender,
      taxId: application.customer.taxId,
      email: application.customer.email,
    },
  };
}

function toDecisionResponse(application: LoanApplicationRecord) {
  return {
    applicationId: application.id,
    status: application.status,
    approvedAmountMinor: application.approvedAmountMinor,
  };
}

/** Runs the mutation body, letting deliberate TRPCErrors through unchanged and
 *  mapping anything else to a generic 500 so internals never leak to clients. */
async function runMutation<T>(
  ctx: RequestContext,
  errorMessage: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TRPCError) {
      throw error;
    }
    ctx.logger.error(
      { error: error instanceof Error ? error.message : String(error) },
      "Unexpected error while processing a loan decision",
    );
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: errorMessage });
  }
}

export const appRouter = t.router({
  loanApplications: t.router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const applications = await ctx.repository.listApplications();
      return applications.map(toView);
    }),

    getForReview: protectedProcedure
      .input(z.object({ applicationId: z.string().min(1) }))
      .query(async ({ ctx, input }) => {
        const application = await ctx.repository.findApplication(input.applicationId);
        if (!application) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
        }
        return toView(application);
      }),

    decide: underwriterProcedure
      .input(decideLoanApplicationSchema)
      .mutation(async ({ ctx, input }) =>
        runMutation(ctx, "Unable to process the decision", async () => {
          const application = await ctx.repository.findApplication(input.applicationId);
          if (!application) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
          }

          ctx.logger.info(
            {
              applicationId: application.id,
              decision: input.decision,
              actorId: ctx.session.user.id,
            },
            "Processing loan decision",
          );

          if (input.decision === "APPROVED") {
            if (application.status !== "PENDING_REVIEW") {
              throw new TRPCError({
                code: "CONFLICT",
                message:
                  "Only an application awaiting initial review may receive an initial approval",
              });
            }
            if (input.approvedAmountMinor === undefined) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "An approved amount is required",
              });
            }
            if (input.approvedAmountMinor > application.requestedAmountMinor) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Approved amount cannot exceed the requested amount",
              });
            }

            const isHighValue = input.approvedAmountMinor > HIGH_VALUE_THRESHOLD_MINOR;
            const result = await ctx.repository.applyDecision({
              applicationId: application.id,
              actorId: ctx.session.user.id,
              expectedStatus: "PENDING_REVIEW",
              newStatus: isHighValue ? "PENDING_CONFIRMATION" : "APPROVED",
              approvedAmountMinor: input.approvedAmountMinor,
              proposedByUserId: isHighValue ? ctx.session.user.id : null,
              reason: input.reason,
              notification: isHighValue ? "APPROVAL_PROPOSED" : "APPROVED",
            });

            if (!result.applied || !result.application) {
              throw new TRPCError({ code: "CONFLICT", message: "Application already decided" });
            }

            await ctx.notificationService.deliver(result.notificationOutboxId);
            return toDecisionResponse(result.application);
          }

          if (input.approvedAmountMinor !== undefined) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Rejection cannot include an approved amount",
            });
          }
          if (
            application.status !== "PENDING_REVIEW" &&
            application.status !== "PENDING_CONFIRMATION"
          ) {
            throw new TRPCError({ code: "CONFLICT", message: "Application already decided" });
          }

          const result = await ctx.repository.applyDecision({
            applicationId: application.id,
            actorId: ctx.session.user.id,
            expectedStatus: application.status,
            newStatus: "REJECTED",
            approvedAmountMinor: null,
            proposedByUserId: null,
            reason: input.reason,
            notification: "REJECTED",
          });

          if (!result.applied || !result.application) {
            throw new TRPCError({ code: "CONFLICT", message: "Application already decided" });
          }

          await ctx.notificationService.deliver(result.notificationOutboxId);
          return toDecisionResponse(result.application);
        }),
      ),

    confirm: underwriterProcedure
      .input(confirmLoanApplicationSchema)
      .mutation(async ({ ctx, input }) =>
        runMutation(ctx, "Unable to confirm the application", async () => {
          const application = await ctx.repository.findApplication(input.applicationId);
          if (!application) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Application not found" });
          }

          ctx.logger.info(
            { applicationId: application.id, actorId: ctx.session.user.id },
            "Processing loan confirmation",
          );

          if (application.status !== "PENDING_CONFIRMATION") {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Only an application awaiting confirmation may be confirmed",
            });
          }

          if (application.proposedByUserId === ctx.session.user.id) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "The underwriter who proposed this approval cannot confirm it",
            });
          }

          const result = await ctx.repository.applyDecision({
            applicationId: application.id,
            actorId: ctx.session.user.id,
            expectedStatus: "PENDING_CONFIRMATION",
            newStatus: "APPROVED",
            approvedAmountMinor: application.approvedAmountMinor,
            proposedByUserId: null,
            reason: input.reason,
            notification: "APPROVED",
          });

          if (!result.applied || !result.application) {
            throw new TRPCError({ code: "CONFLICT", message: "Application already decided" });
          }

          await ctx.notificationService.deliver(result.notificationOutboxId);
          return toDecisionResponse(result.application);
        }),
      ),
  }),
});

export type AppRouter = typeof appRouter;
