# SPEC: Shorten-stay total integrity

Status: Ready for review  
Loop: Full  
ADRs: `0003` desk payments; `0005` server actions for PMS CRUD

## Problem

When an extension is shortened, its billing period is changed before invoice
refresh. The refresh then treats the changed period as unchanged and freezes the
old invoice amount. The reservation rollup can consequently retain the old,
higher extension total, and the guest directory displays it after reload.

## Decision

- A stay invoice whose period changed as part of a shorten operation must be
  repriced, even after its new dates have been persisted.
- Unchanged earlier invoices remain frozen and printable.
- Invoice and reservation rollup writes in this path must surface database
  errors; a shorten operation must not report success when its invoice cannot
  be reconciled.
- The reservation total after a successful shorten equals the sum of the
  refreshed stay invoices. The client submits only a date; all prices are
  calculated on the server.

## Acceptance criteria

- [x] Shortening an extension reprices that extension or zeroes it when fully removed.
- [x] Earlier, unchanged invoices remain frozen.
- [x] The synced reservation total equals the refreshed invoice aggregate.
- [x] Failed invoice-period or rollup writes surface an error rather than a success toast.
- [x] Guest directory total reflects the persisted shortened reservation value after reload.

## Test plan

- Unit: changed invoice periods bypass freezing; unchanged periods remain frozen.
- Unit: a guest directory value uses the post-shorten active-stay total.
- Focused billing: extension-period shortening, payment preservation, invoice rollup, and guest directory tests.
