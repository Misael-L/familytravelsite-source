# Native transport Auth and browser qualification

Run the owned local driver from the repository root:

```sh
python3 supabase/tests/transport_native_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-transport-native-browser-<unique-run>
```

The driver creates a nonce-owned RAM derivative, applies the thirteen pending
migrations locally and starts actual GoTrue/PostgREST. Installed Chrome runs the
actual desktop `TransportModal` and phone `MTransportFormSheet` entrypoints under
the complete planner cohort with `transportForms: true`. It signs synthetic
owner and child accounts in with password and TOTP. It never substitutes a
successful Auth, catalog, context, write or read response.

The run covers complete normalized edits, airport/place/airline observations,
undated creation, explicit legacy conversion, lost save/conversion replies,
same-original retry, cold product recovery, export, confirmed cancellation,
lost cancellation after a new sign-in, two-tab retry/cancel decisions, stale
calendar observations, sign-out privacy and denied openings. Fault injection only
prevents a send or discards a real successful reply. Independent SQL checks bind
exact conversion-original PostgreSQL text, existing file/cost links and unique
created booking identities.

The browser and backend proofs hash their inputs. Do not edit application or
fixture sources during a run. Credentials and failure diagnostics remain private;
the credential payload and only the nonce-owned derivative resources are cleaned
in `finally`. Never prune or reset retained Docker resources to run this test.

This explicit candidate exercises the actual editor entrypoints and full cohort,
not normal App startup, service-worker updates, a frozen older App, physical
official mobile clients or hosted rollout. Those acceptance gates remain in the
delivery plan. Automated transit and import companion authoring stay separate.
