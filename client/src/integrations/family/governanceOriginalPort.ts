import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import type { GovernanceIntent, GovernanceRead, PlannerGovernancePort } from '../../repo/plannerGovernancePort';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import {
  governanceOriginalContext,
  governanceOriginalIntent,
  governanceOriginalSupported,
} from './governanceOriginalContract';
import { governanceFailure, governanceOriginalIdentity } from './governanceOriginalDispatch';
import { governanceOriginalArchiveSnapshot, retainGovernanceOriginal } from './governanceOriginalQueue';
import { createGovernanceOriginalRecovery } from './governanceOriginalRecovery';
import { familyGovernanceOriginalRepo } from './governanceOriginalTransport';
import type { FamilyFrontendRepository } from './repository';
import { FamilyApiError } from './repository';

type Options = {
  source: () => string;
  disposed: () => boolean;
  hydrate: (trip: string) => Promise<void>;
  changeLayer: (trip: string, layer: 'published' | 'myDraft') => Promise<void>;
  requireAdmission?: boolean;
};
/** Only the explicit candidate cohort selects this port. Default startup keeps its v1 dialect. */
export class GovernanceOriginalPort implements PlannerGovernancePort {
  private epoch = 0;
  private pending: { key: string; row: QueuedMutation } | null = null;
  private flight: { key: string; promise: Promise<void> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private options: Options
  ) {}
  reset() {
    this.epoch++;
    this.pending = null;
  }
  private async capture(tripKey: string) {
    const lease = captureReadSession(),
      source = this.options.source(),
      epoch = this.epoch,
      actor = await this.repo.session(),
      trip = await this.repo.tripUuid(tripKey),
      ids = (await this.repo.views()).ids,
      layer = this.repo.getLayer(trip),
      identity = await stayAuthIdentity();
    const check = async () => {
      lease.assertCurrent();
      const actorNow = await this.repo.session();
      lease.assertCurrent();
      const auth = await stayAuthIdentity();
      lease.assertCurrent();
      if (
        this.options.disposed() ||
        source !== this.options.source() ||
        epoch !== this.epoch ||
        actorNow.userId !== actor.userId ||
        actorNow.familyId !== actor.familyId ||
        actorNow.personId !== actor.personId ||
        identity.user_id !== actor.userId ||
        auth.user_id !== identity.user_id ||
        auth.session_id !== identity.session_id ||
        this.repo.knownViews()?.ids !== ids ||
        this.repo.getLayer(trip) !== layer ||
        String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
      )
        governanceFailure('The original governance confirmation ended. Reopen this Trip.');
    };
    await check();
    return { lease, source, actor, trip, ids, layer, identity, check };
  }
  async read(tripKey: string): Promise<GovernanceRead> {
    const c = await this.capture(tripKey),
      v = await familyGovernanceOriginalRepo.context(c.trip);
    await c.check();
    if (
      v.scope.trip_id !== c.trip ||
      v.scope.user_id !== c.actor.userId ||
      v.scope.family_id !== c.actor.familyId ||
      v.scope.person_id !== c.actor.personId ||
      v.scope.session_id !== c.identity.session_id ||
      v.scope.layer !== c.layer
    )
      governanceFailure('Another governance confirmation was returned.');
    if (this.options.requireAdmission !== false && !v.native_controls)
      throw new FamilyApiError(
        409,
        'governance_native_closed',
        'Governance recovery controls are awaiting qualification.'
      );
    return { ...v.view, source_url: c.source, original_context: v };
  }
  async setLayer(tripKey: string, layer: 'published' | 'myDraft') {
    const c = await this.capture(tripKey),
      snapshot = await governanceOriginalArchiveSnapshot(captureWriteSession());
    await c.check();
    if (
      this.pending ||
      originalCommandPending(snapshot.meta) ||
      snapshot.rows.some((r) => creationAffects(r, c.trip, c.ids.register('trip', c.trip)))
    )
      governanceFailure('Resolve the retained original before changing itinerary layer.');
    this.repo.setLayer(c.trip, layer);
    await this.options.changeLayer(c.trip, layer);
  }
  async execute(tripKey: string, intent: GovernanceIntent, view: GovernanceRead) {
    const c = await this.capture(tripKey),
      context = governanceOriginalContext.parse(view.original_context);
    if (
      view.source_url !== c.source ||
      governanceOriginalIdentity(context.view) !==
        governanceOriginalIdentity((({ source_url: _s, original_context: _c, ...v }) => v)(view)) ||
      context.scope.trip_id !== c.trip ||
      context.scope.user_id !== c.actor.userId ||
      context.scope.person_id !== c.actor.personId ||
      context.scope.family_id !== c.actor.familyId ||
      context.scope.session_id !== c.identity.session_id ||
      context.scope.layer !== c.layer
    )
      governanceFailure('Reopen the original governance confirmation in this sign-in.');
    if (this.options.requireAdmission !== false && !context.native_controls)
      governanceFailure('Governance controls are awaiting qualification.');
    const key = governanceOriginalIdentity({ source: c.source, context, intent });
    if (this.pending && this.pending.key !== key)
      governanceFailure('Changed intent cannot replace the retained original.');
    if (this.flight) {
      if (this.flight.key !== key) governanceFailure('Wait for the original governance operation.');
      return this.flight.promise;
    }
    const run = async () => {
      await c.check();
      if (!this.pending) {
        const p = governanceOriginalIntent.parse({
          format: 'family.plan-governance-intent.v2',
          source_url: c.source,
          command: {
            format: 'family.plan-governance.v2',
            operation_id: crypto.randomUUID(),
            scope: context.scope,
            action: intent.action,
            target_id: intent.target,
            observation: structuredClone(intent.observation),
            parameters: structuredClone(intent.parameters),
          },
        });
        if (!governanceOriginalSupported(p.command))
          governanceFailure('This historical proposal remains read only. Its content is preserved.');
        const row = await retainGovernanceOriginal(captureWriteSession(), p, c.ids.register('trip', c.trip));
        await c.check();
        this.pending = { key, row };
      }
      const pending = this.pending;
      const engine = await createGovernanceOriginalRecovery(this.repo, pending.row, {
        source: this.options.source,
        disposed: this.options.disposed,
      });
      try {
        const result = await engine.retry();
        await c.check();
        if (result.status === 'unknown') governanceFailure('The original governance result is not yet confirmed.');
        await this.options.hydrate(c.trip);
        await c.check();
        this.pending = null;
      } catch (e) {
        // A read held by the retained original exposes the existing native recovery surface.
        try {
          await c.check();
          await this.options.hydrate(c.trip);
        } catch {
          /* original/proof remains preserved */
        }
        throw e;
      }
    };
    const flight = Promise.resolve().then(run);
    const slot = { key, promise: flight };
    this.flight = slot;
    try {
      await flight;
    } finally {
      if (this.flight === slot) this.flight = null;
    }
  }
}
