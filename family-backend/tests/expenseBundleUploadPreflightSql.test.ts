import { expect, it } from "vitest";
import wire from "./expenseBundleUploadPreflightSqlFixture.json";
import {
  createExpenseBundleUploadPreflightClient,
  parseExpenseBundleUploadPreflight,
} from "../src/lib/costs/expenseBundleUploadPreflight";

// Exact output from the owned schema265 SQL rehearsal. SQL is authoritative;
// the modeled open-flag tests live separately and cannot admit this fixture.
it.each(Object.entries(wire.fixtures))(
  "reads the SQL %s proof and refuses upload admission",
  async (_name, raw) => {
    expect(wire.passed).toBe(true);
    const p = parseExpenseBundleUploadPreflight(raw);
    const client = createExpenseBundleUploadPreflightClient(async () => raw, {
      source: () => "http://127.0.0.1:58071",
      scope: () => p.scope,
      surface: "native",
      assertCurrent: () => {},
    });
    const query = {
      trip_id: p.scope.trip_id,
      expense_id: p.expense_id,
      ...p.targets,
      publication: p.publication,
    };
    expect(await client.read(query)).toEqual(p);
    expect(p.authority).toEqual({
      costs: true,
      files_metadata: true,
      upload: true,
    });
    expect(p.admission).toEqual({
      uploads: false,
      commands: false,
      native_controls: false,
    });
    expect(p.observation.expense_revision).toBeNull();
    await expect(client.require(query)).rejects.toThrow("not admitted");
  },
);
