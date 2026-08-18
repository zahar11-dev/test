import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DecisionForm } from "../../src/components/DecisionForm";

describe("DecisionForm", () => {
  it("submits an approval in integer minor units", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DecisionForm onSubmit={onSubmit} requestedAmountMinor={500_000} />);

    await user.type(screen.getByLabelText(/Approved amount/), "1250.50");
    await user.type(screen.getByLabelText("Reason"), "Affordability checks passed");
    await user.click(screen.getByRole("button", { name: "Record decision" }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        decision: "APPROVED",
        approvedAmountMinor: 125_050,
        reason: "Affordability checks passed",
      }),
    );
  });

  it("blocks submission and shows an error when the amount exceeds the requested amount", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DecisionForm onSubmit={onSubmit} requestedAmountMinor={500_000} />);

    await user.type(screen.getByLabelText(/Approved amount/), "6000.00");
    await user.type(screen.getByLabelText("Reason"), "Affordability checks passed");
    await user.click(screen.getByRole("button", { name: "Record decision" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot exceed/i);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("blocks submission and shows an error when the reason is empty", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DecisionForm onSubmit={onSubmit} requestedAmountMinor={500_000} />);

    await user.type(screen.getByLabelText(/Approved amount/), "100.00");
    await user.click(screen.getByRole("button", { name: "Record decision" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/reason is required/i);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits a rejection without an approved amount", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<DecisionForm onSubmit={onSubmit} requestedAmountMinor={500_000} />);

    await user.click(screen.getByRole("radio", { name: "Reject" }));
    await user.type(screen.getByLabelText("Reason"), "Income could not be verified");
    await user.click(screen.getByRole("button", { name: "Record decision" }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        decision: "REJECTED",
        reason: "Income could not be verified",
      }),
    );
  });
});
