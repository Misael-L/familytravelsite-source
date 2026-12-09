import fixture from '../../../family-backend/tests/expenseRemovalExportSqlFixture.json';
import { downloadFamilyRemovalExport } from '../../src/integrations/family/familyRemovalExport';
import { state } from './removal-export-provider';
const doc = fixture.records.owner_export;
const text = JSON.stringify(doc, null, 2) + '\n';
const bytes = new TextEncoder().encode(text);
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map((n) => n.toString(16).padStart(2, '0'))
  .join('');
const id = 'fe297000-0000-4000-8000-000000000021';
state.user = doc.requester_user_id;
state.job = {
  id,
  status: 'completed',
  schemaVersion: 14,
  requestedByPersonId: doc.requester_person_id,
  byteSize: bytes.length,
  sha256: digest,
  rowCounts: doc.row_counts,
  attemptCount: 1,
  errorCode: null,
  expiresAt: '2099-01-01T00:00:00Z',
  createdAt: '2026-12-01T00:00:00Z',
  completedAt: '2026-12-01T00:01:00Z',
};
state.manifest = {
  family: doc.family_id,
  signed_url: `${state.source}/storage/v1/object/sign/family-exports/${doc.family_id}/${id}/attempt-1.json?token=synthetic`,
  filename: `family-export-${doc.family_id}-${id}.json`,
  expires_in: 120,
  sha256: digest,
  byte_size: bytes.length,
};
// The transport rejects unknown signer fields. Keep test coordination separate.
const family = state.manifest.family;
delete state.manifest.family;
Object.defineProperty(state.manifest, 'family', { value: family, enumerable: false });
let completion: Promise<any>;
const status = document.querySelector('output')!;
document.querySelector('button')!.onclick = () => {
  status.textContent = 'Reading';
  completion = downloadFamilyRemovalExport(doc.family_id, state.job, () => state.active).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error: String(error) })
  );
  void completion.then((result) => {
    status.textContent = result.ok ? 'Downloaded' : 'Refused';
  });
};
(window as any).__removalExport = {
  text,
  digest,
  state,
  result: () => completion,
  change(kind: string) {
    if (kind === 'user') state.user = id;
    if (kind === 'session') state.session = id;
    if (kind === 'source') state.source = 'https://changed.example.test';
    if (kind === 'host') state.active = false;
    if (kind === 'revocation') state.deny = true;
  },
};
