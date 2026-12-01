import { expect, it } from 'vitest';
import { replacePortableJSON, transferFixture } from '../../../tests/helpers/familyTransportTransfer';
import {
  checkedTransportConversionExport,
  transportConversionExport,
  transportCopyExport,
} from './transportTransferContract';
it('checks the filtered portable text with its own digest and explicit policy', async () => {
  const f = await transferFixture();
  expect(await checkedTransportConversionExport(f.portable)).toEqual(f.portable);
});
it('does not label a filtered export as an exact database original', async () => {
  const f = await transferFixture();
  expect(
    transportConversionExport.safeParse({ ...f.portable, policy: { ...f.portable.policy, exact_original: true } })
      .success
  ).toBe(false);
  expect(transportConversionExport.safeParse({ ...f.portable, original_sha256: f.portable.sha256 }).success).toBe(
    false
  );
});
it('rejects wrong portable text digests', async () => {
  const f = await transferFixture();
  await expect(checkedTransportConversionExport({ ...f.portable, sha256: 'a'.repeat(64) })).rejects.toThrow('digest');
});
it('requires all protected-field rules', async () => {
  const f = await transferFixture();
  await expect(
    checkedTransportConversionExport({ ...f.portable, policy: { ...f.portable.policy, protected_fields: [] } })
  ).rejects.toThrow('policy');
});
for (const key of ['storage_path', 'ACCESS_TOKEN', 'request_sha256'])
  it('rejects a protected field at any structured depth', async () => {
    const f = await transferFixture();
    const raw = JSON.parse(f.portable.original_json);
    raw.reservation.metadata = { nested: [{ [key]: 'private fixture value' }] };
    await expect(checkedTransportConversionExport(await replacePortableJSON(f.portable, raw))).rejects.toThrow(
      'Protected'
    );
  });
it('preserves ordinary free text without treating its words as structured keys', async () => {
  const f = await transferFixture();
  const raw = JSON.parse(f.portable.original_json);
  raw.reservation.metadata = { text: 'A note mentioning storage_path.' };
  const p = await replacePortableJSON(f.portable, raw);
  expect(await checkedTransportConversionExport(p)).toEqual(p);
});
it('preserves exact large-number text through worker-style JSON serialization', async () => {
  const f = await transferFixture();
  const original_json = f.portable.original_json.replace(
    '"raw":[1,null,"preserve"]',
    '"raw":[9007199254740993,0.12345678901234567890123456789]'
  );
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original_json))),
    (v) => v.toString(16).padStart(2, '0')
  ).join('');
  const encoded = new TextEncoder().encode(JSON.stringify({ ...f.portable, original_json, sha256 }));
  const p = await checkedTransportConversionExport(JSON.parse(new TextDecoder().decode(encoded)));
  expect(p.original_json).toContain('9007199254740993');
});
it('rejects mismatched portable owners', async () => {
  const f = await transferFixture();
  await expect(checkedTransportConversionExport({ ...f.portable, trip_id: f.origin.trip_id })).rejects.toThrow('owner');
});
it('accepts an explicit restricted exported reference', async () => {
  const f = await transferFixture();
  expect(
    transportCopyExport.parse({
      format: 'family.transport-copy-export.v1',
      trip_id: f.origin.trip_id,
      reservation_id: f.origin.reservation_id,
      original_retained: true,
      original: null,
    }).original
  ).toBeNull();
});
