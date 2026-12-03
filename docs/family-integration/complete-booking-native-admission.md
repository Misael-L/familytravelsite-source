# Complete booking backend admission candidate

B02e4b1 builds on the separately bound normal-App booking candidate. It qualifies
the backend declarations and real native proposal authorship before the exact
retained production-client compatibility gate, B02e4b2. This is local qualification;
the production profile, hosted database and Cloudflare version are unchanged.

The new migration changes only `native_controls` in five existing context/view
functions. Context versions 2 and 3 and review versions 2 through 6 inherit the
qualified declaration through their existing calls. Function signatures, owners,
search paths, EXECUTE grants, session/MFA checks, Family scope, Direct/Propose
policy and every save/review/outcome validator remain unchanged. No table,
column, row rewrite or new privilege is needed for this admission metadata.
The earlier proposal-list endpoint retains its historical declaration; the
complete native workspace uses the coherent review-view endpoint instead.

Ordinary App startup in the booking candidate now requires the backend's literal
boolean `true` before opening an edit, conversion or review session. A backend
that still declares `false` is refused before a save or decision is retained.
Historical context packets still parse with `false`; historical command and
outcome grammars are unchanged. Explicit fixture opt-ins keep their existing
contracts. This declaration is UI qualification, not authorization: the server
still checks the real actor and original command for every operation.

The normal authorship test found that the shared legacy governance UI treats a
published Propose outcome as a prompt to use the older draft workflow. That hid
Edit even though the new complete booking context admits Propose directly. The
complete, backend-qualified booking port now advertises proposal-form support.
Only the published `reservation_edit` entrypoint uses that support with an
actual Propose outcome. Other capabilities, transport controls, denied/stale
controllers and legacy profiles remain unchanged. Inline title/status/delete
mutations stay hidden for this proposer; changes go through the whole observed
proposal form instead. Raw booking writers still refuse.

The owned-service rehearsal exercises injected migration failure, explicit
rollback and reapplication against populated data. It compares every existing
function body and ACL, permits changes to exactly the five declarations and
verifies the booking/companion/original/review graph is preserved. Actual
password/TOTP sessions check each context and review version for owner and
proposer; anonymous, AAL1 and foreign-Family callers remain refused.

`client/tests/browser/booking-admission/run.mjs` builds ordinary index/main/App
with the bound booking candidate. `supabase/tests/booking_native_admission.py`
runs it against nonce-owned RAM Postgres/Auth/PostgREST services. Credentials
stay in an owner-only runtime file, are excluded from the build and are removed
in cleanup. Only the gateway's anonymous-key lookup is translated; user JWTs
and successful business responses are real and unchanged. Other origins,
service workers and sockets remain blocked.

The normal browser flow includes real native author proposal creation, full
owner review, both conversion directions, hotel detail editing after precise
clock conversion, actual Person selection, lost-reply recovery, later-session
cancellation and cold terminal archive reads in desktop and touch phone
viewports. It must not be described as physical/native-app, service-worker,
provider or deployed-artifact acceptance.

Remaining B02e4b2 acceptance must use independently retained, unmodified schema210
production bytes on the same source/site-owned database. Warm prior tabs, cold
startup, reconnect, cache clearing and actual logout must preserve schema15/17/18
pending originals, armed cancellations and archive-only v9 history. Returning to
the candidate must recover the exact original once or explicitly cancel it;
old writers must not truncate unsupported booking companions. Old-client unit
fixtures and an independently rebuilt old commit do not replace that test.

After compatibility, B02e4c requires fresh recovery/cutover and rollback
preparation plus a frozen source/artifact review. B02e4d owns hosted acceptance
and controlled rollout. TREK v5.2.2 remains deferred.
