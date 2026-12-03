# Complete booking production-profile release build

This qualifier builds ordinary index/main/App with `FAMILY_RELEASE_BUILD=1`,
the separately selected `primary-complete-booking-production-v1` profile and
the approved production site/source commitments. It validates both emitted
release receipts before exercising the real installed SDK and native controls.
The candidate-only selector remains candidate-only; older production, fallback
and preview profiles retain their existing booking behavior.

```sh
python3 supabase/tests/booking_production_profile.py \
  --source-state /private/tmp/<verified-recovery-state>.json \
  --origin-config /private/tmp/<reviewed-origin-config>.json \
  --prior-artifact /private/tmp/<retained-production210-dist> \
  --fixture-dir /private/tmp/family-booking-production-<unique-run>
```

The operator restores only nonce-owned local services and requires the existing
schema231 native-controls declarations. It reuses the independently pinned
3,799-file production210 validator and complete older-client lifecycle matrix.
Desktop and touch-phone checks cover native authorship/review, response loss,
schema15/17/18 originals, armed cancellation, terminal v9 history, warm/cold
older startup, reconnect, actual exports, cache controls and real global sign-out.
An independent export audit checks active Auth user, Person, Family, Trip and
source. All successful Auth and business responses come from the owned services;
there are no invented sessions or successful business responses.

The release descriptor, public configuration, source inputs, fixture modules and
compiled output are bound in the proof. The operator checks unchanged database
bodies/ACLs and advisor findings, removes credentials and cleans up only its own
services. Providers, sockets and service workers are blocked. No hosted request,
deployment, migration or source publication is part of this qualifier.

This is local release-profile qualification. Fresh recovery/cutover capture,
rollback preparation, the final frozen public source/artifact, exact-artifact
acceptance and hosted acceptance remain separate gates. It does not qualify a
physical device, the official mobile app or service-worker lifecycle.
