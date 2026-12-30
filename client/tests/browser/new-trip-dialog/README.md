# New Trip retained-dialog browser check

Run from the repository root with the pinned Node runtime:

```sh
node client/tests/browser/new-trip-dialog/run.mjs /private/tmp/family-new-trip-dialog22-browser-review
```

The runner compiles the actual dialog, retained-draft model and submission controller, then exercises desktop and phone rendering in Chrome with real source-owned IndexedDB and Web Locks. Auth identities, remote creation/cover ports and catalogue/photo responses are explicitly synthetic. Unsplash thumbnails are fulfilled with an owned PNG; all other external browser requests are rejected.

The fixture covers the five-step undated proposal flow, copied upload and verified-photo restoration, close/cold reload without automatic send, lost creation replies, full original review, later-sign-in refusal to resend the original and independent image cancellation. Footer geometry and horizontal fit are asserted. The private output retains screenshots, the compiled fixture and a proof with source/artifact hashes.

This is local UI and lifecycle evidence. It grants no website or native writer admission, and is not a genuine SDK/Auth/RLS/Storage, provider tracking or exact production artifact acceptance test. Those remain separate delivery-plan prerequisites.
