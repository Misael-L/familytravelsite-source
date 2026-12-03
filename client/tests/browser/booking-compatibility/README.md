# Exact production210 / complete booking compatibility

Run the owned local-service operator with the independently retained deployed
artifact. A rebuild of its source does not qualify this gate.

```sh
python3 supabase/tests/booking_client_compatibility.py \
  --source-state /private/tmp/<verified-recovery-state>.json \
  --origin-config /private/tmp/<reviewed-origin-config>.json \
  --prior-artifact /private/tmp/<retained-production210-dist> \
  --fixture-dir /private/tmp/family-booking-compatibility-<unique-run>
```

`production210.mjs` independently pins the source, complete 3,799-file manifest,
entry bundle, approved source/key pair and deployed profile. It verifies all
bytes before and after qualification. The candidate uses ordinary index/main/App
and the complete booking candidate profile. Both clients use the same logical
website, API source and actual source/account-owned IndexedDB. Auth, MFA and
business responses come from nonce-owned local services; no successful business
response or session is invented.

Native product controls create schema15 hotel originals, schema17 conversion
originals and schema18 review originals. Response loss preserves their uncertainty.
Warm old tabs, cold old startup, reconnect, actual download/export and cache
controls must preserve the full queue and journal byte for byte. No test writes
records into IndexedDB or invokes application stores.

Cancellation checks discover already committed hotel edits and approvals without
sending another cancellation. Genuinely unsent hotel, conversion and review
originals in all three formats exercise lost cancellation replies and must retain
the same original and armed intent. Actual old-client global sign-out must issue a
real Auth revocation, deny the old token at the backend and preserve the opaque
work. Successor MFA may inspect/cancel the original but cannot execute an unknown
earlier-session command. A cancellation request cannot undo an already committed
edit or approval. Terminal archive-only v9 history remains preserved as well.

An independent operator audit also validates every exported original against the
active Auth user, Person, Family, Trip and source while retaining its original
session scope. The export is the old product's real download. It must include the exact queue
and complete journal without automatic replay. Exported synthetic private work
stays in the owner-only fixture directory. Credentials stay out of Vite and are
removed in cleanup. Source, fixture, compiled candidate and prior bytes are frozen.
Providers, sockets and service workers are blocked; only owned loopback services
are used. This does not qualify worker lifecycle, physical/native clients or
hosted rollout.
