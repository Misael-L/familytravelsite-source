# Lifecycle release: protected source/version preparation

The source and inactive-version portion of B02f4c3b3c2b is complete. Cloudflare
version `1baab22c-54df-4b6c-9c7a-2d2caa45b54a` is staged behind Access. Its matching
website source is published as `source-20261204-cfab67c`. Production stays on
`4725b6ee-d540-4b42-8b7f-0190c5bf9358`. No Supabase change or QA reactivation occurred.

The upload uses the original 3,481-file frozen artifact from `cfab67c45`, with
manifest SHA-256 `4d39bc0c70b49dadd919b275e8231794bf7f9c3623a4871d04b92cb9cd4ee6ed`.
Its earlier 260 exact-artifact browser checks remain the product qualification;
this preparation does not count them as new checks. Separate corresponding-source
compilation proves buildability and never replaces the frozen candidate.

The current publisher requires an actual Cloudflare version ID. The successor
preparation order therefore puts protected inactive upload before matching source
publication. Both are complete before the short SQL-maintenance window starts.
The previous order and coordinator proofs remain immutable historical inputs;
the new preparation binding supersedes only the external preparation ordering.

The original frozen commit's own reviewed source policy is used. Its selected
cleanup-file omission predates the newer private backend revision, so using the
newer policy with this frozen commit correctly fails exact-scope validation.
No source/scanner guard is relaxed. All 19,513 retained application files match
raw frozen Git objects and executable flags after a fresh independent GitHub
fetch. The additional release manifest binds the actual inactive version ID.
The mirror main/tag publication is atomic and preserves its explicit main lease.

Twelve guard contracts cover altered identities/settings/headers, unsafe paths,
changed operator/preimage and consumed intents. Sixty-six source contracts pass.
Actual dry-run/upload/readback confirms the release tag and artifact message,
asset-only bindings, compatibility date, SPA settings, complete raw/parsed headers
and anonymous Access challenge. Active deployment and route preimages stay exact.
The live build and public-config identities still name the previous active release.
These metadata checks do not claim authenticated HTTP/browser acceptance of the
new remote asset bodies; that remains part of hosted QA.

The first non-uploading dry run stopped at a symlinked installed Wrangler package.
Resolving the installed package before strict regular-file validation fixes that
check; the corrected dry run and single upload pass. Failed source-preparation
attempts also remain separate from the successful build/publication proof.
Both write intents are consumed. An uncertain reply requires inspection and
never permits automatic upload/publication replay.

The full B02f4c3b3c2b unit remains in progress. Next: concrete cleanup Edge writer
and complete dependency readback, fresh target/recovery admission, binding these
prepared receipts into a new exact ordered plan, then final executable admission.
The cleanup packet, database/handoff SQL and frozen website stay unchanged.
No schema239 or cleanup deployment, production activation or whole-flow hosted
acceptance is admitted by this preparation. B02f4c3c performs controlled rollout
and hosted acceptance after those gates. TREK v5.2.2 stays deferred.

Evidence: `evidence/trek-521/b02f4c3b3c2b-booking-lifecycle-preparation.json`.
