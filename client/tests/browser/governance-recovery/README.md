# Local governance recovery controls

Run with the pinned Node24 dependencies and local Chrome:

```sh
node client/tests/browser/governance-recovery/run.mjs \
  /private/tmp/family-b02g4c2-governance-20261204/browser-<fresh-generation>
```

This compiles the real governance handler, retained-original queue/archive, recovery
engine, normal planner recovery dispatcher and product recovery/cancellation
controls. IndexedDB uses the actual source/Family/Person-owned database and Web
Locks. RPC and Auth are controlled synthetic services; all external requests are
blocked. No real credential, hosted service or production artifact is used.

The16 checks cover desktop1440×1000 and phone390×844, controls after a true page
reload, confirmed lost-reply recovery without another submission, old-sign-in
retry refusal, harmless cancellation dismissal, explicit cancellation with an
unchanged archived original, archive-only interrupted cancellation and a guarded
completion callback. The callback is test composition; the separate actual
cohort tests verify full planner publication and the native proposal confirmation.
Screenshots capture each layout's second cancellation confirmation.

The proof binds application/fixture inputs and the compiled artifact manifest,
and refuses console faults or outside requests. These checks do not qualify
normal App bootstrap, physical-phone Safari, the official app or a Cloudflare
release. Default governance v2 admission remains closed pending B02g5.
