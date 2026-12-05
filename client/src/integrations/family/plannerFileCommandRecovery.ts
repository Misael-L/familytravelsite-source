import { FileMetadataRecoverySession,type MetadataRecoveryEnvironment } from './fileMetadataRecoverySession';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { creationAffects } from './creationIntentQueue';
import { fileCommandQueue, fileFailure, fileOriginal } from './fileCommandOriginal';
import { FileCommandSession, type FileCommandEnvironment } from './fileCommandSession';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import type { FamilyFrontendRepository } from './repository';
export function createPlannerFileCommandRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment & {
    fileLifecycle?:boolean;
    prepareFileRecovery?:MetadataRecoveryEnvironment['prepareCurrent'];
    prepareFiles?: FileCommandEnvironment['prepareCurrent'];
    onFileCancelled?: () => Promise<void>;
  }
): Pick<PlannerTaskRecovery, 'inspect'> {
  const { owner, check, native, source, checkSession, layer } = capturePlannerSessionContext(repo, trip, env, () =>
    fileFailure()
  );
  return {
    inspect: async (visible = () => true, signal) => {
      const active = () => {
        check();
        if (!visible() || signal?.aborted) throw fileFailure();
      };
      active();
      const actor = await checkSession(() => {});
      active();
      if (native === undefined || layer !== 'published') return null;
      const rows = (await owner.db.mutationQueue.toArray()).filter((r) => creationAffects(r, trip, native));
      active();
      if (rows.length !== 1) return null;
      const row = rows[0],
        parsed = fileOriginal.safeParse(row.body);
      if (!parsed.success || row.status === 'syncing' || !fileCommandQueue.matches(row, parsed.data, native))
        return null;
      const p = parsed.data,
        s = p.command.scope;
      if (
        p.source_url !== source ||
        s.trip_id !== trip ||
        s.user_id !== actor.userId ||
        s.family_id !== actor.familyId ||
        s.person_id !== actor.personId
      )
        return null;
      const auth = await stayAuthIdentity();
      active();
      const oldSession = auth.session_id !== s.session_id;
      let session: FileCommandSession | FileMetadataRecoverySession | undefined;
      const engine = () => {
        active();
        return (session ??= env.fileLifecycle ? new FileMetadataRecoverySession(repo,{source:env.source,disposed:()=>!visible()||!env.current()||Boolean(signal?.aborted),prepareCurrent:env.prepareFileRecovery},p,{expected:row,cold:true}) : new FileCommandSession(
          repo,
          {
            source: env.source,
            disposed: () => !visible() || !env.current() || Boolean(signal?.aborted),
            prepareCurrent: env.prepareFiles,
          },
          p,
          { expected: row, cold: true }
        ));
      };
      const run = async (action: 'check' | 'retry' | 'cancel') => {
        active();
        const e = engine();
        let r = await e.reconcile(action === 'cancel');
        if (r.status === 'unknown' && action === 'retry') r = oldSession ? await e.reconcile(true) : await e.submit();
        if (r.status === 'none') throw fileFailure();
        if (r.status === 'cancelled') await env.onFileCancelled?.();
        return r.status;
      };
      return {
        domain: 'planner',
        name: p.file_name,
        action: 'update',
        checkLabel: 'Check original file result',
        retryLabel: oldSession ? 'Cancel old-session file attempt' : 'Retry original file change',
        ...(oldSession ? { intent: 'cancel-command' as const } : {}),
        creation: {
          operation_id: row.id,
          label: 'Cancel original file change…',
          ariaLabel: 'Original file change',
          description:
            'Cancel this original file change? A completed change stays completed. An unreceived change will not be applied.',
          prepare: async () => {
            active();
            return {
              original: structuredClone(row),
              check: () => run('check'),
              cancel: async () => {
                const r = await run('cancel');
                if (r === 'unknown') throw fileFailure();
                return r;
              },
            };
          },
        },
        check: () => run('check'),
        retry: () => run('retry'),
      } satisfies RetainedTask;
    },
  };
}
