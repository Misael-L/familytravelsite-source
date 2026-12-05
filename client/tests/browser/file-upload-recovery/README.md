# Local Files upload recovery browser qualification

Run from the repository root with the pinned Node runtime:

```sh
node client/tests/browser/file-upload-recovery/run.mjs /private/tmp/family-b03a2-durable-upload-20261204/browser-final
```

This compiles the shared Files manager and recovery controls, native file slice,
source-owned IndexedDB store and retained upload port. The Supabase SDK is real;
its Storage and finalizer transport, permission result and planner refresh are
controlled synthetic fixtures. No hosted Auth, Storage or Edge acceptance is
claimed. Network requests outside the localhost browser fixture are refused.

Desktop and phone viewports exercise native file selection, normal completion,
lost Storage replies, lost finalizer replies, failed complete refresh, page
reload and explicit recovery. Checks bind the exact source inputs and compiled
artifact, require one object/registration and identical retained/remote digests,
and verify viewport fit and 44 px recovery buttons. A confirmed upload is not
prepended twice by the native slice. No automatic replay is allowed on reload.

The fixture is an ESNext Chrome test build, not the deployable website artifact,
a physical-device Safari test or a complete real-service planner qualification.
The optional cohort flag is absent from normal bootstrap. New files with
metadata/attachment companions are refused before retention until B03b/B04.
