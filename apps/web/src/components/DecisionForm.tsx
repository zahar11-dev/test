"use client";

import { useId, useState, type FormEvent } from "react";

import { formatMoney, parseAmountToMinorUnits } from "@/lib/money";

export interface DecisionFormValue {
  decision: "APPROVED" | "REJECTED";
  approvedAmountMinor?: number | undefined;
  reason: string;
}

interface DecisionFormProps {
  requestedAmountMinor: number;
  disabled?: boolean;
  onSubmit(value: DecisionFormValue): Promise<void> | void;
}

export function DecisionForm({
  requestedAmountMinor,
  disabled = false,
  onSubmit,
}: DecisionFormProps) {
  const [decision, setDecision] = useState<DecisionFormValue["decision"]>("APPROVED");
  const [approvedAmount, setApprovedAmount] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const amountErrorId = useId();
  const reasonErrorId = useId();

  function validateAmount(): number | null {
    if (decision !== "APPROVED") {
      return null;
    }
    const minor = parseAmountToMinorUnits(approvedAmount);
    if (minor === null || minor <= 0) {
      setAmountError("Enter a whole amount in euros and cents, greater than zero.");
      return null;
    }
    if (minor > requestedAmountMinor) {
      setAmountError(
        `Approved amount cannot exceed the requested ${formatMoney(requestedAmountMinor)}.`,
      );
      return null;
    }
    setAmountError(null);
    return minor;
  }

  function validateReason(): boolean {
    if (!reason.trim()) {
      setReasonError("A reason is required.");
      return false;
    }
    setReasonError(null);
    return true;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const reasonValid = validateReason();
    const amountMinor = validateAmount();
    if (!reasonValid || (decision === "APPROVED" && amountMinor === null)) {
      return;
    }

    setSubmitting(true);
    try {
      const value: DecisionFormValue =
        decision === "APPROVED"
          ? { decision, approvedAmountMinor: amountMinor ?? undefined, reason: reason.trim() }
          : { decision, reason: reason.trim() };
      await onSubmit(value);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="decision-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <fieldset disabled={disabled || submitting}>
        <legend>Decision</legend>
        <label className="radio-row">
          <input
            checked={decision === "APPROVED"}
            name="decision"
            onChange={() => {
              setDecision("APPROVED");
              setAmountError(null);
            }}
            type="radio"
            value="APPROVED"
          />
          Approve
        </label>
        <label className="radio-row">
          <input
            checked={decision === "REJECTED"}
            name="decision"
            onChange={() => {
              setDecision("REJECTED");
              setAmountError(null);
            }}
            type="radio"
            value="REJECTED"
          />
          Reject
        </label>

        {decision === "APPROVED" ? (
          <label>
            Approved amount
            <span className="input-affix">
              <span aria-hidden="true">€</span>
              <input
                aria-describedby={amountError ? amountErrorId : undefined}
                aria-invalid={amountError ? true : undefined}
                inputMode="decimal"
                onBlur={validateAmount}
                onChange={(event) => setApprovedAmount(event.target.value)}
                placeholder="0.00"
                required
                value={approvedAmount}
              />
            </span>
            {amountError ? (
              <p className="field-error" id={amountErrorId} role="alert">
                {amountError}
              </p>
            ) : null}
          </label>
        ) : null}

        <label>
          Reason
          <textarea
            aria-describedby={reasonError ? reasonErrorId : undefined}
            aria-invalid={reasonError ? true : undefined}
            onBlur={validateReason}
            onChange={(event) => setReason(event.target.value)}
            required
            rows={4}
            value={reason}
          />
          {reasonError ? (
            <p className="field-error" id={reasonErrorId} role="alert">
              {reasonError}
            </p>
          ) : null}
        </label>

        <button className="primary-button" type="submit">
          {submitting ? "Saving…" : "Record decision"}
        </button>
      </fieldset>
    </form>
  );
}
