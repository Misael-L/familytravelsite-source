import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import { EXPENSE_REMOVAL_EXPORT_MAX_BYTES } from "../../lib/exports/expenseRemovalExport";
import type { FamilyExportJob } from "./familyExport";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
const failure = () =>
  Error(
    "The Family export changed or is unavailable. Refresh Family exports before continuing.",
  );
function check(v: unknown): asserts v {
  if (!v) throw failure();
}
function fields(v: unknown, keys: string): Record<string, any> {
  check(v && typeof v === "object" && !Array.isArray(v));
  check(Object.keys(v).sort().join(",") === keys.split(" ").sort().join(","));
  return v as Record<string, any>;
}
function sourceOrigin(raw: string) {
  const u = new URL(raw);
  check(
    u.origin === raw &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" && u.hostname === "127.0.0.1")),
  );
  return raw;
}
function checkedHistoryExportJob(
  value: FamilyExportJob,
  version: 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25,
) {
  const job = structuredClone(value);
  expenseId(job.id);
  expenseId(job.requestedByPersonId);
  check(
    job.schemaVersion === version &&
      job.status === "completed" &&
      typeof job.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(job.sha256) &&
      Number.isSafeInteger(job.byteSize) &&
      job.byteSize! > 0 &&
      job.byteSize! <= EXPENSE_REMOVAL_EXPORT_MAX_BYTES &&
      Number.isSafeInteger(job.attemptCount) &&
      job.attemptCount >= 1 &&
      job.attemptCount <= 5 &&
      job.rowCounts &&
      typeof job.rowCounts === "object" &&
      !Array.isArray(job.rowCounts) &&
      Object.values(job.rowCounts).every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ),
  );
  return job;
}
export type RemovalExportArtifact = {
  signedUrl: string;
  filename: string;
  sha256: string;
  byteSize: number;
  expiresIn: number;
};
export type RemovalExportReadOwner = StayAuthIdentity & {
  source: string;
  assertCurrent(): void;
};
/** Fixed request/sign/reauthorize operations, with captured SDK/source/host and
 * current sign-in fences. No predecessor fallback, raw table read or retry. */
function createHistoryExportTransport(
  version: 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25,
  expectedIdentity?: StayAuthIdentity,
) {
  const owner = captureFamilyOperation(),
    source = sourceOrigin(getSupabaseUrl()),
    client = getSupabaseBrowserClient(),
    expected = expectedIdentity
      ? {
          user_id: expenseId(expectedIdentity.user_id),
          session_id: expenseId(expectedIdentity.session_id),
        }
      : undefined;
  const current = () => {
    owner.assertCurrent();
    check(getSupabaseUrl() === source && getSupabaseBrowserClient() === client);
  };
  async function operation<T>(
    run: (identity: StayAuthIdentity, fence: () => Promise<void>) => Promise<T>,
  ) {
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (expected) check(expenseIdentity(expected) === expenseIdentity(opening));
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      check(expenseIdentity(now) === expenseIdentity(opening));
    };
    await fence();
    try {
      const result = await run(opening, fence);
      await fence();
      return result;
    } finally {
      await fence();
    }
  }
  return {
    request(rawFamily: string): Promise<FamilyExportJob> {
      const family = expenseId(rawFamily);
      return operation(async () => {
        const { data, error } = await owner.perform(() =>
          client.rpc(
            version === 25
              ? "request_family_trip_invitation_export_v1"
              : version === 24
                ? "request_family_photo_tracking_export_v1"
                : version === 23
                  ? "request_family_new_trip_export_v1"
                  : version === 22
                    ? "request_family_trip_external_cover_export_v1"
                    : version === 21
                      ? "request_family_trip_link_export_v1"
                      : version === 20
                        ? "request_family_trip_metadata_export_v1"
                        : version === 19
                          ? "request_family_trip_identity_export_v1"
                          : version === 18
                            ? "request_family_trip_lifecycle_export_v1"
                            : version === 17
                              ? "request_family_booking_lifecycle_export_v1"
                              : version === 16
                                ? "request_family_removal_copy_cancellation_export_v2"
                                : version === 15
                                  ? "request_family_removal_copy_export_v2"
                                  : "request_family_expense_removal_export_v2",
            {
              p_family_id: family,
            },
          ),
        );
        if (error) throw error;
        const r = fields(
          data,
          "id family_id schema_version status can_manage created_at expires_at",
        );
        check(
          r.family_id === family &&
            r.schema_version === version &&
            r.status === "queued" &&
            r.can_manage === true &&
            typeof r.created_at === "string" &&
            Number.isFinite(Date.parse(r.created_at)) &&
            typeof r.expires_at === "string" &&
            Number.isFinite(Date.parse(r.expires_at)),
        );
        return {
          id: expenseId(r.id),
          status: "queued",
          schemaVersion: version,
          requestedByPersonId: null,
          byteSize: null,
          sha256: null,
          rowCounts: {},
          errorCode: null,
          attemptCount: 0,
          createdAt: r.created_at,
          expiresAt: r.expires_at,
          completedAt: null,
        };
      });
    },
    readArtifact<T>(
      rawFamily: string,
      rawJob: FamilyExportJob,
      read: (
        artifact: RemovalExportArtifact,
        owner: RemovalExportReadOwner,
      ) => Promise<T>,
    ): Promise<{ value: T; filename: string }> {
      const family = expenseId(rawFamily),
        job = checkedHistoryExportJob(rawJob, version);
      return operation(async (identity, fence) => {
        const { data, error } = await owner.perform(() =>
          client.functions.invoke("get-family-export-download", {
            body: { family_id: family, job_id: job.id },
          }),
        );
        if (error) throw error;
        const r = fields(
            data,
            "signed_url expires_in filename sha256 byte_size",
          ),
          filename = `family-export-${family}-${job.id}.json`;
        check(
          r.sha256 === job.sha256 &&
            r.byte_size === job.byteSize &&
            r.filename === filename &&
            Number.isSafeInteger(r.expires_in) &&
            r.expires_in > 0 &&
            r.expires_in <= 120 &&
            typeof r.signed_url === "string" &&
            r.signed_url.length <= 16384,
        );
        const u = new URL(r.signed_url);
        check(
          u.origin === source &&
            !u.username &&
            !u.password &&
            !u.hash &&
            u.pathname ===
              `/storage/v1/object/sign/family-exports/${family}/${job.id}/attempt-${job.attemptCount}.json` &&
            [...u.searchParams.keys()].join(",") === "token" &&
            !!u.searchParams.get("token"),
        );
        await fence();
        const value = await owner.perform(() =>
          read(
            {
              signedUrl: r.signed_url,
              filename,
              sha256: r.sha256,
              byteSize: r.byte_size,
              expiresIn: r.expires_in,
            },
            { ...identity, source, assertCurrent: current },
          ),
        );
        await fence();
        // Permissions/session can be revoked while bytes are in flight. Check the
        // current SQL authorization again before returning anything for delivery.
        const authorization = await owner.perform(() =>
          client.rpc("authorize_family_export_download", {
            p_family_id: family,
            p_job_id: job.id,
          }),
        );
        if (authorization.error) throw authorization.error;
        const a = fields(
          authorization.data,
          "job_id family_id schema_version byte_size sha256 filename expires_at",
        );
        check(
          a.family_id === family &&
            a.job_id === job.id &&
            a.schema_version === version &&
            a.byte_size === job.byteSize &&
            a.sha256 === job.sha256 &&
            a.filename === filename &&
            typeof a.expires_at === "string" &&
            Number.isFinite(Date.parse(a.expires_at)),
        );
        await fence();
        return { value, filename };
      });
    },
  };
}

// Callers select a fixed dialect; there is no downgrade, retry or raw-table fallback.
export function checkedRemovalExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 14);
}
export function checkedRemovalCopyExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 15);
}
export function createExpenseRemovalExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(14, expectedIdentity);
}
export function createRemovalCopyExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(15, expectedIdentity);
}

export function checkedRemovalCopyCancellationExportJob(
  value: FamilyExportJob,
) {
  return checkedHistoryExportJob(value, 16);
}
export function createRemovalCopyCancellationExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(16, expectedIdentity);
}

export function checkedBookingLifecycleExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 17);
}
export function createBookingLifecycleExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(17, expectedIdentity);
}

export function checkedTripLifecycleExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 18);
}
export function createTripLifecycleExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(18, expectedIdentity);
}

export function checkedTripIdentityExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 19);
}
export function createTripIdentityExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(19, expectedIdentity);
}

export function checkedTripMetadataExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 20);
}
export function createTripMetadataExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(20, expectedIdentity);
}

export function checkedTripLinkExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 21);
}
export function createTripLinkExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(21, expectedIdentity);
}

export function checkedTripExternalCoverExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 22);
}
export function createTripExternalCoverExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(22, expectedIdentity);
}

export function checkedNewTripExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 23);
}
/** Existing23 artifacts remain readable; this adapter admits no new23 request. */
export function createNewTripExportReadTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  const transport = createHistoryExportTransport(23, expectedIdentity);
  return { readArtifact: transport.readArtifact };
}
export function checkedPhotoTrackingExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 24);
}
export function createPhotoTrackingExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(24, expectedIdentity);
}

export function checkedTripInvitationExportJob(value: FamilyExportJob) {
  return checkedHistoryExportJob(value, 25);
}
export function createTripInvitationExportTransport(
  expectedIdentity?: StayAuthIdentity,
) {
  return createHistoryExportTransport(25, expectedIdentity);
}
