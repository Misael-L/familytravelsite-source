# Shared transport field browser checks

Run from the repository root with the approved Node 24 runtime and a fresh output
directory:

```sh
node client/tests/browser/transport-form/run.mjs \
  /private/tmp/family-transport-form-<unique-run>
```

The runner compiles the actual controlled field components and opens installed
Google Chrome at desktop and phone widths. It uses synthetic complete documents,
Trip days and injected catalog observations. It makes no backend requests and
does not simulate a successful save; its submit button validates a local document
representation only. Every request outside the local fixture origin is blocked
and causes qualification failure.

Checks cover unchanged round-trips, independent note edits, fractional seconds,
separate DST-fold offsets, undated days, explicit source/carrier choices,
destructive route preview/cancellation/confirmation, preserved unaffected legs
and absence of horizontal page overflow. `browser-proof.json` records cases,
compiled hashes and qualification limits. `verified-inputs-private.json` binds
the exact application and fixture inputs; do not change them during a run.

Desktop/phone shell integration, catalog search, observed saves, Auth, original
retention/recovery, normal App startup and hosted acceptance are not qualified by
these field-only checks. The earlier real Auth/protocol evidence remains separate.
