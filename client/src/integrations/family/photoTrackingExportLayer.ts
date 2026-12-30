import { z } from 'zod';
import { metadataExportId as id, metadataExportStamp as stamp } from './tripMetadataExportSchema';
export const PHOTO_TRACKING_EXPORT_TABLES = [
  'photo_download_uses_v1',
  'photo_download_jobs_v1',
  'photo_download_attempts_v1',
  'photo_download_dispatches_v1',
  'photo_download_results_v1',
  'photo_download_reviews_v1',
] as const;
export const PHOTO_TRACKING_EXPORT_POLICY = Object.freeze({
  format: 'family.photo-tracking-export-policy.v1',
  mode: 'preserve_only',
  history: 'family_scoped',
  provider_facts: 'referenced_only',
  credentials: 'excluded',
  restore: 'no_dispatch_or_requeue_or_review',
  dispatch_allowed: false,
  requeue_allowed: false,
  review_allowed: false,
});
const schemas = {
  photo_download_uses_v1: z.object({ id, trip_id: id, fact_id: id, recorded_at: stamp }).strict(),
  photo_download_jobs_v1: z
    .object({
      id,
      use_id: id,
      state: z.enum(['queued', 'leased', 'dispatching', 'retry_wait', 'uncertain', 'delivered', 'blocked', 'stopped']),
      current_attempt_id: id.nullable(),
      available_at: stamp,
      recorded_at: stamp,
    })
    .strict(),
  photo_download_attempts_v1: z
    .object({ id, job_id: id, attempt_no: z.number().int().min(1).max(5), issued_at: stamp, expires_at: stamp })
    .strict(),
  photo_download_dispatches_v1: z.object({ attempt_id: id, recorded_at: stamp }).strict(),
  photo_download_results_v1: z
    .object({
      attempt_id: id,
      outcome: z.enum(['delivered', 'rate_limited', 'rejected', 'uncertain', 'abandoned']),
      http_status: z.number().int().min(200).max(599).nullable(),
      retry_after_seconds: z.number().int().min(0).max(86400).nullable(),
      recorded_at: stamp,
    })
    .strict(),
  photo_download_reviews_v1: z
    .object({
      id,
      job_id: id,
      expected_attempt_id: id.nullable(),
      action: z.enum(['retry', 'stop']),
      accept_duplicate_risk: z.boolean(),
      resulting_state: z.enum(['retry_wait', 'stopped']),
      recorded_at: stamp,
    })
    .strict(),
};
function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid preserve-only provider tracking export');
}
function index<T extends object>(rows: readonly T[], key: keyof T) {
  const result = new Map<string, T>();
  for (const row of rows) {
    const v = row[key];
    check(typeof v === 'string' && !result.has(v));
    result.set(v, row);
  }
  return result;
}
const time = (value: string) => Date.parse(value);
function policy(raw: unknown) {
  check(raw && typeof raw === 'object' && !Array.isArray(raw));
  const v = raw as Record<string, unknown>;
  check(Object.keys(v).length === Object.keys(PHOTO_TRACKING_EXPORT_POLICY).length);
  for (const [k, value] of Object.entries(PHOTO_TRACKING_EXPORT_POLICY)) check(v[k] === value);
}
/** Data validation only. Retained machine IDs are never dispatch/lease authority. */
export function validatePhotoTrackingExportLayer(d: Record<string, unknown>) {
  check(d.schema_version === 24 && d.financial_format === 'family.financial-export.v21');
  policy(d.photo_tracking_restore_policy);
  const raw = z.record(z.string(), z.unknown()).parse(d.tables),
    family = id.parse(d.family_id);
  const t = {
    photo_download_uses_v1: schemas.photo_download_uses_v1.array().parse(raw.photo_download_uses_v1),
    photo_download_jobs_v1: schemas.photo_download_jobs_v1.array().parse(raw.photo_download_jobs_v1),
    photo_download_attempts_v1: schemas.photo_download_attempts_v1.array().parse(raw.photo_download_attempts_v1),
    photo_download_dispatches_v1: schemas.photo_download_dispatches_v1.array().parse(raw.photo_download_dispatches_v1),
    photo_download_results_v1: schemas.photo_download_results_v1.array().parse(raw.photo_download_results_v1),
    photo_download_reviews_v1: schemas.photo_download_reviews_v1.array().parse(raw.photo_download_reviews_v1),
  };
  const uses = index(t.photo_download_uses_v1, 'id'),
    jobs = index(t.photo_download_jobs_v1, 'id'),
    attempts = index(t.photo_download_attempts_v1, 'id'),
    dispatches = index(t.photo_download_dispatches_v1, 'attempt_id'),
    results = index(t.photo_download_results_v1, 'attempt_id');
  index(t.photo_download_reviews_v1, 'id');
  const trips = index(
    z.object({ trip_id: id, family_id: id }).passthrough().array().parse(raw.trip_metadata_snapshots_v1),
    'trip_id'
  );
  const facts = index(z.object({ id }).passthrough().array().parse(raw.external_photo_facts_v1), 'id');
  const neededFacts = new Set<string>(),
    used = new Set<string>();
  for (const u of uses.values()) {
    check(trips.get(u.trip_id)?.family_id === family && facts.has(u.fact_id));
    neededFacts.add(u.fact_id);
  }
  for (const a of attempts.values()) {
    check(jobs.has(a.job_id));
    check(time(a.expires_at) - time(a.issued_at) === 60000);
  }
  for (const dispatch of dispatches.values()) {
    const a = attempts.get(dispatch.attempt_id);
    check(a && time(dispatch.recorded_at) >= time(a.issued_at) && time(dispatch.recorded_at) < time(a.expires_at));
  }
  for (const r of results.values()) {
    const a = attempts.get(r.attempt_id),
      sent = dispatches.get(r.attempt_id);
    check(a);
    if (r.outcome === 'abandoned')
      check(
        !sent && r.http_status === null && r.retry_after_seconds === null && time(r.recorded_at) >= time(a.expires_at)
      );
    else {
      check(sent && time(r.recorded_at) >= time(sent.recorded_at));
      const status = r.http_status;
      if (r.outcome === 'delivered')
        check(status !== null && status >= 200 && status <= 299 && r.retry_after_seconds === null);
      else if (r.outcome === 'rate_limited') check(status === 429);
      else if (r.outcome === 'rejected')
        check(status !== null && status >= 300 && status <= 499 && r.retry_after_seconds === null);
      else check((status === null || status >= 500) && r.retry_after_seconds === null);
    }
  }
  for (const r of t.photo_download_reviews_v1) {
    check(
      jobs.has(r.job_id) &&
        r.resulting_state === (r.action === 'retry' ? 'retry_wait' : 'stopped') &&
        (!r.accept_duplicate_risk || r.action === 'retry')
    );
    if (r.expected_attempt_id === null)
      check(r.action === 'stop' && !t.photo_download_attempts_v1.some((a) => a.job_id === r.job_id));
    else {
      const a = attempts.get(r.expected_attempt_id);
      check(a && a.job_id === r.job_id && time(r.recorded_at) >= time(a.issued_at));
      if (r.action === 'retry') {
        const result = results.get(a.id);
        check(a.attempt_no < 5);
        if (
          !result ||
          result.outcome === 'uncertain' ||
          (result.outcome === 'delivered' && time(result.recorded_at) >= time(r.recorded_at))
        )
          check(r.accept_duplicate_risk && dispatches.has(a.id));
        else check(['rejected', 'rate_limited', 'abandoned'].includes(result.outcome));
      }
    }
  }
  for (const j of jobs.values()) {
    check(uses.has(j.use_id) && !used.has(j.use_id));
    used.add(j.use_id);
    const a = t.photo_download_attempts_v1.filter((v) => v.job_id === j.id).sort((x, y) => x.attempt_no - y.attempt_no),
      reviews = t.photo_download_reviews_v1
        .filter((r) => r.job_id === j.id)
        .sort((x, y) => time(x.recorded_at) - time(y.recorded_at));
    check(a.every((v, i) => v.attempt_no === i + 1) && reviews.length <= 9);
    check(time(j.recorded_at) >= time(uses.get(j.use_id)!.recorded_at));
    for (let i = 0; i < a.length; i++) {
      const next = a[i];
      check(time(next.issued_at) >= time(j.recorded_at));
      if (i === 0) continue;
      const prev = a[i - 1],
        observed = results.get(prev.id);
      check(time(next.issued_at) >= time(prev.issued_at));
      const automatic =
        observed &&
        ['abandoned', 'rate_limited'].includes(observed.outcome) &&
        time(observed.recorded_at) <= time(next.issued_at);
      const reviewed = reviews.some(
        (r) => r.action === 'retry' && r.expected_attempt_id === prev.id && time(r.recorded_at) <= time(next.issued_at)
      );
      check(automatic || reviewed);
    }
    for (const review of reviews) {
      check(
        !a.some(
          (v) =>
            time(v.issued_at) < time(review.recorded_at) &&
            v.attempt_no > (review.expected_attempt_id ? attempts.get(review.expected_attempt_id)!.attempt_no : 0)
        )
      );
    }
    const current = j.current_attempt_id === null ? undefined : attempts.get(j.current_attempt_id),
      last = a[a.length - 1],
      lastReview = reviews[reviews.length - 1];
    check(last ? current?.id === last.id : j.current_attempt_id === null);
    const result = current ? results.get(current.id) : undefined,
      sent = current ? dispatches.get(current.id) : undefined,
      delivered = a.some((v) => results.get(v.id)?.outcome === 'delivered');
    switch (j.state) {
      case 'queued':
        check(a.length === 0 && reviews.length === 0);
        break;
      case 'leased':
        check(current && !sent && !result);
        break;
      case 'dispatching':
        check(current && sent && !result);
        break;
      case 'uncertain':
        check(current && sent && (!result || result.outcome === 'uncertain'));
        break;
      case 'delivered':
        check(delivered);
        break;
      case 'stopped':
        check(lastReview?.action === 'stop' && !delivered);
        break;
      case 'blocked':
        check(
          result &&
            (result.outcome === 'rejected' ||
              (current?.attempt_no === 5 && ['rate_limited', 'abandoned'].includes(result.outcome)))
        );
        break;
      case 'retry_wait':
        check(
          current &&
            ((lastReview?.action === 'retry' && lastReview.expected_attempt_id === current.id) ||
              (result && current.attempt_no < 5 && ['rate_limited', 'abandoned'].includes(result.outcome)))
        );
        break;
    }
    check(j.state === 'delivered' || !delivered);
    if (lastReview?.action === 'stop') check(j.state === 'stopped' || j.state === 'delivered');
  }
  check(used.size === uses.size);
  return {
    neededFacts,
    evidence: {
      format: 'family.photo-tracking-export-evidence.v1' as const,
      mode: 'preserve_only' as const,
      dispatchAllowed: false as const,
      requeueAllowed: false as const,
      reviewAllowed: false as const,
      tables: t,
    },
  };
}
