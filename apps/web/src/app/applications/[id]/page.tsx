"use client";

import { useParams } from "next/navigation";
import { ConfirmationPanel } from "@/components/ConfirmationPanel";
import { DecisionForm, type DecisionFormValue } from "@/components/DecisionForm";
import { formatMoney } from "@/lib/money";
import { useActingUser } from "@/lib/session";
import { trpc } from "@/lib/trpc";

import { Providers } from "../../providers";

function friendlyErrorMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case "CONFLICT":
      return "This application was already decided by someone else. Reload to see the latest status.";
    case "FORBIDDEN":
      return "You aren't allowed to take this action on this application.";
    case "UNAUTHORIZED":
      return "Your session is no longer valid. Reload and try again.";
    case "NOT_FOUND":
      return "This application could not be found.";
    default:
      return fallback;
  }
}

function ApplicationReview() {
  const params = useParams<{ id: string }>();
  const applicationId = params.id;
  const { user } = useActingUser();
  const utils = trpc.useUtils();

  const application = trpc.loanApplications.getForReview.useQuery({ applicationId });
  const decide = trpc.loanApplications.decide.useMutation({
    onSuccess: () => void utils.loanApplications.invalidate(),
  });
  const confirm = trpc.loanApplications.confirm.useMutation({
    onSuccess: () => void utils.loanApplications.invalidate(),
  });

  if (application.isPending) {
    return <main className="shell">Loading application…</main>;
  }

  if (application.isError) {
    return (
      <main className="shell" role="alert">
        Could not load this application: {application.error.message}
      </main>
    );
  }

  const item = application.data;

  async function submitDecision(value: DecisionFormValue) {
    const amount =
      value.approvedAmountMinor === undefined
        ? {}
        : { approvedAmountMinor: value.approvedAmountMinor };
    await decide.mutateAsync({
      applicationId,
      decision: value.decision,
      reason: value.reason,
      ...amount,
    });
  }

  async function submitConfirmation(reason: string) {
    await confirm.mutateAsync({ applicationId, reason });
  }

  async function submitRejectionFromConfirmation(reason: string) {
    await decide.mutateAsync({ applicationId, decision: "REJECTED", reason });
  }

  const isProposer = item.proposedByUserId !== null && item.proposedByUserId === user.id;
  const activeError = decide.error ?? confirm.error;

  return (
    <main className="shell">
      <div className="eyebrow">Application {item.id}</div>
      <div className="title-row">
        <h1>{item.customer.fullName}</h1>
        <span className={`status status-${item.status.toLowerCase()}`}>
          {item.status.replaceAll("_", " ")}
        </span>
      </div>

      <section className="summary-card" aria-labelledby="application-summary">
        <h2 id="application-summary">Application summary</h2>
        <dl>
          <div>
            <dt>Requested</dt>
            <dd>{formatMoney(item.requestedAmountMinor)}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{item.customer.email}</dd>
          </div>
          {item.approvedAmountMinor !== null ? (
            <div>
              <dt>
                {item.status === "PENDING_CONFIRMATION" ? "Proposed amount" : "Approved amount"}
              </dt>
              <dd>{formatMoney(item.approvedAmountMinor)}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      {item.status === "PENDING_REVIEW" ? (
        <section aria-labelledby="record-decision">
          <h2 id="record-decision">Record a decision</h2>
          <DecisionForm
            disabled={decide.isPending}
            onSubmit={submitDecision}
            requestedAmountMinor={item.requestedAmountMinor}
          />
        </section>
      ) : null}

      {item.status === "PENDING_CONFIRMATION" ? (
        <section aria-labelledby="record-decision">
          <h2 id="record-decision">Awaiting confirmation</h2>
          <p className="lede">
            This approval was proposed above the delegated-authority threshold and needs independent
            confirmation from another underwriter before it becomes final.
          </p>
          <ConfirmationPanel
            blockedReason={
              isProposer
                ? "You proposed this approval, so you cannot confirm it yourself. Another underwriter must confirm or reject it."
                : undefined
            }
            canConfirm={!isProposer}
            disabled={confirm.isPending || decide.isPending}
            onConfirm={submitConfirmation}
            onReject={submitRejectionFromConfirmation}
          />
        </section>
      ) : null}

      {activeError ? (
        <p className="error" role="alert">
          {friendlyErrorMessage(activeError.data?.code, activeError.message)}
        </p>
      ) : null}

      {item.status === "APPROVED" || item.status === "REJECTED" ? (
        <p className="notice">This application has already been processed.</p>
      ) : null}
    </main>
  );
}

export default function ApplicationReviewPage() {
  return (
    <Providers>
      <ApplicationReview />
    </Providers>
  );
}
