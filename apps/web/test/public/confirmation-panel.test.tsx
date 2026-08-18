import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmationPanel } from "../../src/components/ConfirmationPanel";

describe("ConfirmationPanel", () => {
  it("confirms with the entered reason", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    render(<ConfirmationPanel canConfirm onConfirm={onConfirm} onReject={onReject} />);

    await user.type(screen.getByLabelText("Reason"), "Independently verified affordability");
    await user.click(screen.getByRole("button", { name: "Confirm approval" }));

    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith("Independently verified affordability"),
    );
    expect(onReject).not.toHaveBeenCalled();
  });

  it("disables confirmation and explains why when the current user proposed it", async () => {
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    render(
      <ConfirmationPanel
        blockedReason="You proposed this approval, so you cannot confirm it yourself."
        canConfirm={false}
        onConfirm={onConfirm}
        onReject={onReject}
      />,
    );

    expect(screen.getByRole("button", { name: "Confirm approval" })).toBeDisabled();
    expect(screen.getByRole("note")).toHaveTextContent(/cannot confirm it yourself/i);
  });

  it("still allows rejection when the current user proposed it", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    render(<ConfirmationPanel canConfirm={false} onConfirm={onConfirm} onReject={onReject} />);

    await user.type(screen.getByLabelText("Reason"), "New adverse information surfaced");
    await user.click(screen.getByRole("button", { name: "Reject" }));

    await waitFor(() => expect(onReject).toHaveBeenCalledWith("New adverse information surfaced"));
  });

  it("blocks submission when the reason is empty", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    render(<ConfirmationPanel canConfirm onConfirm={onConfirm} onReject={onReject} />);

    await user.click(screen.getByRole("button", { name: "Confirm approval" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/reason is required/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
