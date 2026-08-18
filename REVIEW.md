# Initial review

Complete this file before making implementation changes.

## Critical issues

1. **Authorization check is a no-op.** `underwriterProcedure` in [router.ts](apps/api/src/router.ts) tests `if (!ctx.session.user.role)`, which is false for every role string, including `SUPPORT`. Any authenticated session — not just `UNDERWRITER` — can currently record a binding loan decision. This directly violates "Only a session user whose role is exactly `UNDERWRITER` may record a decision" and is the single highest-risk defect in the slice.
2. **Unauthenticated, unauthorized hard-delete endpoint.** `loanApplications.delete` is registered on the bare `t.procedure` (no session check at all) and permanently deletes a `LoanApplication` row. Any network caller can destroy an application with no identity check. It also isn't part of the specified business workflow and conflicts with the immutable-audit-trail requirement (a deleted application's audit rows become orphaned/unreachable, or the delete fails ungracefully once a `LoanDecisionAudit` FK exists). This is dead, dangerous surface area with no product requirement behind it.
3. **No dual-control workflow exists.** The schema has only `PENDING_REVIEW`/`APPROVED`/`REJECTED`; every approval finalizes immediately regardless of amount. The entire delegated-authority / independent-confirmation requirement — the core of this exercise — is unimplemented.
4. **Blanket `catch` erases error semantics.** `decide`'s `try { ... } catch { throw INTERNAL_SERVER_ERROR("Decision failed") }` swallows every deliberately-thrown `TRPCError` (`NOT_FOUND`, `CONFLICT`, `BAD_REQUEST`) and reports them all as an opaque 500. Clients can't distinguish "already decided" from "validation failed" from "the server broke," and server logs/metrics will misclassify normal business outcomes as unhandled failures.
5. **Read-then-write race on the decision path.** `decide` loads the application, checks `status`, then issues a separate `updateApplication`, with no transaction and no optimistic concurrency check. Two concurrent decisions against the same `PENDING_REVIEW` application can both pass the status check and both write, corrupting `approvedAmountMinor`/`status` and producing two audit rows that both claim to be the effective decision.
6. **Notifications are never sent.** `LoanNotifier` is fully implemented but never called anywhere in the router. `APPROVAL_PROPOSED`/`APPROVED`/`REJECTED` notifications are a stated requirement with no code path today.

## Non-critical improvements

1. Frontend money parsing (`Math.round(Number(approvedAmount) * 100)`) round-trips through floating point and doesn't reject malformed input (extra decimal places, thousands separators, exponents) at the boundary; an exact string-based minor-unit parser is safer and gives better inline validation.
2. `decideLoanApplicationSchema` accepts any JS `number` for `approvedAmountMinor` (negative, fractional, non-finite); integer/positivity constraints belong in the zod schema itself, not only in hand-written post-hoc checks.
3. There is no way to act as a different seeded underwriter from the browser — the dev context defaults to `user-underwriter-1` and the web app never sends `x-user-id`/`x-user-role` — so the "a different underwriter must confirm" rule cannot be exercised end-to-end without hand-crafted requests.
4. `ApplicationsList`/review screen have no status styling or copy for a future `PENDING_CONFIRMATION` state.

## Implementation plan

1. Add an additive Prisma migration: new `PENDING_CONFIRMATION` enum value, nullable `proposedByUserId` on `LoanApplication` (records who made a high-value proposal, for the self-confirmation block), and a `NotificationOutbox` table for durable, at-least-once notification delivery.
2. Redesign `LoanRepository` around one atomic `applyDecision` transition: a single conditional update (`WHERE id = ? AND status = expectedStatus`) plus the audit insert plus the outbox insert, all in one DB transaction, so decisions are race-safe and every effective decision has a matching audit and notification record or none of them do.
3. Fix the authorization bug; delete the unauthenticated `delete` endpoint.
4. Implement business rules: threshold branch on `decide` (≤1,000,000 finalizes, >1,000,000 proposes), a new `confirm` mutation for the confirmation step (blocks the original proposer, requires `PENDING_CONFIRMATION`), rejection allowed from either non-terminal state by any underwriter, terminal-state immutability, exact-integer amount validation bounded by the requested amount.
5. Add a small notification service that delivers the just-enqueued outbox row after the decision transaction commits and marks it sent/failed, plus a reusable sweep method for future retry infrastructure.
6. Update the in-memory test repository to the new interface/contract so existing and new tests exercise the same guarantees as the Prisma implementation.
7. Frontend: exact decimal→minor-units parser, `PENDING_CONFIRMATION` UI (proposed amount, confirm action, disabled+explained for the original proposer), a lightweight dev "acting as" user switcher, accessible inline validation and error messaging.
8. Add focused tests for the highest risks (see below) and run `pnpm test && pnpm lint && pnpm format:check && pnpm build`.

## What I will not complete within the timebox

1. Real authentication/session verification. The header-based dev identity (`x-user-id`/`x-user-role`, fully client-supplied) remains — it's a pre-existing dev harness, not something introduced here — but it is a hard blocker for production and is called out explicitly below.
2. A scheduled sweeper that retries stuck/failed notification outbox rows. The table and a `flushPending()` method exist so this is a small follow-up, but nothing invokes it on an interval — scheduling infrastructure is explicitly out of scope per TASK.md.
3. Idempotency keys / server-side duplicate-submission protection. Double-submit is only mitigated client-side (disabling the button while a mutation is in flight).
4. A dedicated audit/decision-history view in the UI. The data is fully captured server-side; no screen renders it.
5. A multi-connection concurrency stress test against a live Postgres instance. I verified the conditional-update pattern is logically race-safe and is a well-established safe pattern for single-statement Postgres updates, and covered the guard logic in tests, but did not run a true concurrent-connection load test to empirically prove it.

## Production readiness

### Observability

Structured log events (via the existing `AppLogger`) at each decision transition (propose/finalize/confirm/reject) with application id, actor id, previous/new status, and outcome, plus a distinct log line for notification delivery success/failure with the outbox id — never the customer PII fields. Metrics I'd add operationally: counters for decisions by outcome and by rejection reason code, a gauge/counter for `NotificationOutbox` rows stuck in `PENDING`/`FAILED` past a threshold age (this is the key leading indicator that notification delivery is silently broken), and error-rate alerts on the `decide`/`confirm` procedures split by TRPCError code so spikes in `CONFLICT` (contention) are distinguishable from `INTERNAL_SERVER_ERROR` (real bugs).

### Rollout and rollback

The migration is additive only (new enum value, new nullable column, new table) so it is forward-compatible with the currently-deployed code and safe to apply ahead of the application deploy. Roll out API before web (the API safely serves old and new shapes; the old web build simply won't exercise the new `confirm` mutation). Rollback is redeploying the previous API/web images; the schema does not need to be reverted since old code never reads the new column/table/enum value and additive changes don't invalidate existing rows. The one care point: once a real approval has entered `PENDING_CONFIRMATION` on new code, rolling back to old code leaves that application in a status the old code doesn't understand — old code cannot decide it further, but it also can't corrupt it, since old code's queries don't special-case status values. That application would simply wait for forward-fix.

### Known limitations

Header-based dev identity is unauthenticated and fully client-controlled — this must be replaced with real session/JWT verification before any real deployment; every authorization decision in this exercise is only as trustworthy as that identity. Notification delivery is at-least-once and best-effort synchronous-after-commit; a crash between commit and delivery leaves a row `PENDING` with no automatic retry until a sweeper is added. No idempotency protection against duplicate submissions beyond client-side button disabling. No rate limiting or abuse protection on any mutation.
