# Automation and capability qualification — B02g4c3

This locally completes the remaining B02g4 context qualification. Implementation: `ac7b39615cc488381fa7c3c575eed408196a4520`. Production, hosted Supabase schema240, native/import admission, provider configuration and the frozen production artifact are unchanged. No new database or backend code is introduced. TREK v5.2.2 remains deferred.

## Configured and unconfigured paths

The Family extractor is a local deterministic document parser with retained source-owned async jobs. Its source/review/confirmation and manual transport Direct/Propose paths retain their earlier local qualifications. The client Family adapter still declares `bookingImport=false`, `aiParsing=false`, LLM images off and no plugin/provider contributions. Automated transit has no connected Family service and remains unavailable. These are client-adapter capabilities, not official-app or worker health compatibility.

The existing import handler rejected `force-ai` but silently treated `fallback-on-empty` or an unknown mode as local parsing. It now accepts only absent/`no-ai` for the configured extractor. Both explicit AI modes refuse as unconfigured. Unknown or duplicate modes refuse as ambiguous/invalid before a parse job or source retention. This does not enable the ordinary import button: complete import/native admission remains a later step.

Manual transport/proposal and governance original recovery remain the previously qualified optional candidates. No provider, automated transit writer, generic legacy writer or new upstream feature is activated by this unit. Document-provider implementation remains within the file/expense and later feature phases.

## Stale plugin feed correction

Four new checks reproduced a real stale-result gap: clearing plugin sessions did not retire an in-flight feed, private-session retirement left an already loaded feed in memory, an older result could override a newer empty Family response, and a late failure could mark a cleared feed loaded.

Plugin loads now capture the existing private read session and a request generation, following the established addon-loader pattern. Logout/private-session retirement clears the volatile feed and brokered sessions and advances the generation. Late successes/failures cannot restore state or purge a successor's session storage. A current successful response still loads the existing stock plugin types/categories, and a current failed refresh keeps its established behavior. The new guards introduce no provider configuration.

## Qualification

All **2,105 client regression tests in 72 files** passed with no skips. The focused parser/plugin/capability selection passed **37** tests, including the four reproduced plugin races and 18 discovery, unsupported-provider and extraction-mode cases. Existing async parsing/source retention, native transport/import/governance, stock planner dialogs, booking import UI, background tasks, dashboard/settings and auth validation suites remain passing.

Client TypeScript passed with an 8 GiB heap. Strict targeted lint passed with zero warnings. The large application handler has eight existing diagnostics; its one reviewed complexity score decreases from39 to38 and the other diagnostics are unchanged. No new diagnostic was introduced. Its complete source differs from the baseline only by the helper import and mode-validation call. Existing health/native/import admission declarations remain byte-identical.

All **66 source contracts** passed. Independent export verification and preservation additionally check exact retained blobs/modes, all 1,031 unchanged private exclusions, the three unchanged closed migrations, the original production migration bytes and the unchanged frozen production artifact. All five reviewed client source/test files remain retained; no new private exclusion is added. The approved recovery drive receives an appended source/evidence checkpoint without replacing earlier generations or `COMPLETE.json`.

No new browser, hosted, real-service or advisor qualification is claimed for this state/dispatch-only change. The unchanged database and previous native integration qualifications remain inherited. Evidence: `docs/family-integration/evidence/trek-521/b02g4c3-automation-capabilities.json`. Checks: `/private/tmp/family-b02g4c3-automation-20261204`. The failing pre-fix plugin run is diagnostic evidence, not qualification. Nothing was published or deployed.

## Delivery dependency correction and next step

B02g4 and its B02g4c context units are locally qualified. B02g remains open for B02g5 complete retained application/release qualification. That qualification requires requested file and expense companions: B02h already depends on B03/B04, and B02g5 now explicitly depends on B02g4 and B02h.

Next is **B03 private files and attachments**, followed by B04 expense/receipt workflows and B02h transactional/separately durable companion integration, then B02g5 complete application/release qualification. B03's B01 source inventory and S06 local protections are available; begin by inspecting its retained upload/finalization and current permission contracts. Do not skip requested companions, lift gates or replay consumed schema240 rollout journals.

No outside-chat user action is needed for the next local preparation.
