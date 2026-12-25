# Decisions

## Balances

PostgreSQL stores payments as `numeric(18,2)`. Decimal strings keep cents exact in GraphQL. A transfer is one ledger row. A trigger updates each affected balance once per batch, in the same transaction. Checking funds never requires summing the full history.

Only completed entries change the balance. Open outgoing holds reduce available funds. Alice's hold 23 reserved 80.00 and settled for 64.50, releasing 15.50. Hold 22 still reserves 300.00. Failed holds release the full amount.

Monthly totals separate currencies and use UTC. Internal transfers between the same user's accounts are excluded. Refunds and chargebacks count when posted, so Bob has two April entries even though they net to zero.

## Concurrent requests

Both replicas call `post_payment`. It locks accounts in ascending ID order to prevent deadlocks on opposite transfers. A separate `READ COMMITTED` check sees debits committed while waiting.

If supplied, `requestId` is locked first. Identical retries return the saved receipt. Changing the amount or either account fails.

`Query.user` takes one SQL snapshot and skips history aggregation when the client omits `transactions`.

## Startup

A single migration job advances the seed sequences before either replica starts. The first payment gets ID 71. Only the migration image needs the Prisma CLI. The runtime image measured 98 MB locally, with Nest starting in about a second.
