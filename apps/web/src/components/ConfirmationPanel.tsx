"use client";

import { useId, useState, type FormEvent } from "react";

export interface ConfirmationPanelProps {
  disabled?: boolean;
  canConfirm: boolean;
  blockedReason?: string | undefined;
  onConfirm(reason: string): Promise<void> | void;
  onReject(reason: string): Promise<void> | void;
}

export function ConfirmationPanel({
  disabled = false,
  canConfirm,
  blockedReason,
  onConfirm,
  onReject,
}: ConfirmationPanelProps) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<"confirm" | "reject" | null>(null);
  const reasonErrorId = useId();

  function validateReason(): boolean {
    if (!reason.trim()) {
      setReasonError("A reason is required.");
      return false;
    }
    setReasonError(null);
    return true;
  }

  async function handleAction(event: FormEvent<HTMLButtonElement>, action: "confirm" | "reject") {
    event.preventDefault();
    if (!validateReason()) {
      return;
    }
    setSubmitting(action);
    try {
      if (action === "confirm") {
        await onConfirm(reason.trim());
      } else {
        await onReject(reason.trim());
      }
    } finally {
      setSubmitting(null);
    }
  }

  const isSubmitting = submitting !== null;

  return (
    <form className="decision-form confirmation-panel">
      <fieldset disabled={disabled || isSubmitting}>
        <legend>Confirm this proposed approval</legend>

        {!canConfirm && blockedReason ? (
          <p className="notice" role="note">
            {blockedReason}
          </p>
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

        <div className="confirmation-actions">
          <button
            className="primary-button"
            disabled={!canConfirm}
            onClick={(event) => void handleAction(event, "confirm")}
            title={canConfirm ? undefined : blockedReason}
            type="button"
          >
            {submitting === "confirm" ? "Confirming…" : "Confirm approval"}
          </button>
          <button
            className="secondary-button"
            onClick={(event) => void handleAction(event, "reject")}
            type="button"
          >
            {submitting === "reject" ? "Rejecting…" : "Reject"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
