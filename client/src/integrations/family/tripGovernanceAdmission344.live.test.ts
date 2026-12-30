import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readFamilyTripInvitationExportDocument } from './tripInvitationExport';
const path = process.env.FAMILY_TRIP_GOVERNANCE_ADMISSION344_FIXTURES;
it.skipIf(!path)(
  'validates admitted governance and New Trip export25 originals and refuses forged digests',
  async () => {
    if (
      !path?.startsWith('/private/tmp/family-trip-governance-admission344-') ||
      !path.endsWith('/client-private.json')
    )
      throw Error('Owned admission344 fixture required');
    const input = JSON.parse(readFileSync(path, 'utf8')) as {
      documents: { path: string; sha256: string }[];
      proof: string;
    };
    expect(input.documents).toHaveLength(3);
    let tampered = 0,
      newTripTampered = 0;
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
      const creation = structuredClone(forged);
      if (creation.tables.new_trip_operations_v1.length) {
        expect(creation.tables.new_trip_operations_v1).toHaveLength(1);
        creation.tables.new_trip_operations_v1[0].request_sha256 = '0'.repeat(64);
        await expect(readFamilyTripInvitationExportDocument(JSON.stringify(creation))).rejects.toThrow();
        newTripTampered++;
      }
      const own = forged.tables.trip_invitation_acceptances_v1;
      if (own.length) {
        own[0].request_sha256 = '0'.repeat(64);
        await expect(readFamilyTripInvitationExportDocument(JSON.stringify(forged))).rejects.toThrow();
        tampered++;
      }
    }
    expect(tampered).toBe(1);
    expect(newTripTampered).toBe(1);
    expect(requesters.size).toBe(3);
    expect(families.size).toBe(2);
    writeFileSync(
      input.proof,
      JSON.stringify({
        complete: true,
        documents: 3,
        tampered_originals_refused: tampered,
        tampered_creation_originals_refused: newTripTampered,
      })
    );
  },
  120000
);
