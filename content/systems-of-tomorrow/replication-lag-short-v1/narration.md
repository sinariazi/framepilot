# Why Your Database Returns Old Data After You Save

## lag-01 — Saved, then missing

Your profile says your new name is saved. You refresh the page, and the old name comes back. Did the database lose your update?

## lag-02 — Write to the primary

The application sends your change to the primary database. The primary commits the new name and confirms success. A separate read replica still has the previous value.

## lag-03 — Two copies, different values

In asynchronous replication, the primary can acknowledge a write before the replica applies it. A read routed to that replica returns an older version of your profile.

## lag-04 — The replica catches up

When the replica finally applies the change, subsequent fresh reads can see the new name. That gap between the primary and replica is called replication lag.

## lag-05 — Read your own write

For a read that must reflect your own update, read from the primary or wait until the replica has caught up. Replication improves capacity, not automatic freshness.
