import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readFamilyTripInvitationExportDocument } from './tripInvitationExport';
const path = process.env.FAMILY_COMBINED_GOVERNANCE343_FIXTURES;
it.skipIf(!path)(
  'validates actual combined governance export25 snapshots and refuses forged original digests',
  async () => {
    if (!path?.startsWith('/private/tmp/family-governance-combined343-') || !path.endsWith('/client-private.json'))
      throw Error('Owned combined343 fixture required');
    const input = JSON.parse(readFileSync(path, 'utf8')) as {
      documents: { path: string; sha256: string }[];
      proof: string;
    };
    expect(input.documents).toHaveLength(3);
    let tampered = 0;
    const requesters = new Set<string>(),
      families = new Set<string>();
    for (const file of input.documents) {
      expect(file.path.startsWith(path.slice(0, path.lastIndexOf('/') + 1))).toBe(true);
      const text = readFileSync(file.path, 'utf8');
      expect(createHash('sha256').update(text).digest('hex')).toBe(file.sha256);
      const document = await readFamilyTripInvitationExportDocument(text);
      expect(document.snapshot).toEqual(JSON.parse(text));
      const forged = JSON.parse(text) as {
        family_id: string;
        requester_person_id: string;
        tables: Record<string, Record<string, unknown>[]>;
      };
      requesters.add(forged.requester_person_id);
      families.add(forged.family_id);
      const own = forged.tables.trip_invitation_acceptances_v1;
      if (own.length) {
        own[0].request_sha256 = '0'.repeat(64);
        await expect(readFamilyTripInvitationExportDocument(JSON.stringify(forged))).rejects.toThrow();
        tampered++;
      }
    }
    expect(tampered).toBe(1);
    expect(requesters.size).toBe(3);
    expect(families.size).toBe(2);
    writeFileSync(input.proof, JSON.stringify({ complete: true, documents: 3, tampered_originals_refused: tampered }));
  },
  120000
);
