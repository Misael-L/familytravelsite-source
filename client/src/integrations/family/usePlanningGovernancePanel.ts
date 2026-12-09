import { expenseIdentity, parseExactExpenseState } from '@family/backend/lib/costs/expenseContract';
import { planningCountInput } from '@family/backend/lib/costs/expensePlanning';
import type {
  PlanningProposal,
  PlanningProposalContext,
  PlanningProposalList,
} from '@family/backend/lib/costs/expensePlanningGovernance';
import { useLayoutEffect, useRef, useState } from 'react';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { onFamilyActorChange } from './actorEvents';
import { createAuthenticatedPlanningGovernanceWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import {
  checkedPlanningGovernanceEntry,
  readPlanningGovernanceJournal,
  withdrawPreparedPlanningGovernance,
} from './planningGovernanceJournal';
import { planningGovernanceFailure } from './planningGovernanceOriginal';
import { planningGovernanceQualificationEnabled } from './planningGovernanceQualification';
import type { PlanningEditorOwner } from './useExpensePlanningEditor';
type Workspace = Awaited<ReturnType<typeof createAuthenticatedPlanningGovernanceWorkspace>>;
type Intent =
  | { kind: 'propose'; args: Parameters<Workspace['prepareProposal']>[0] }
  | { kind: 'review'; args: Parameters<Workspace['prepareReview']>[0] }
  | { kind: 'withdraw'; args: Parameters<Workspace['prepareWithdrawal']>[0] };
type Binding = {
  expense: PlanningEditorOwner['expense'];
  check(): void;
  current(): boolean;
  read(): Promise<{ entries: OriginalCommandEntry[]; blocked: boolean }>;
  open(): Promise<Workspace>;
  withdraw(e: OriginalCommandEntry): Promise<unknown>;
};
const business = (entry: OriginalCommandEntry) => {
  const p = checkedPlanningGovernanceEntry(entry).original;
  return p.command.kind === 'propose' ? p.command.context.business : p.proposal!.original_business;
};
/** A current Costs cohort owns this panel. Opening reads only local originals;
 * no optimistic money/count publication or automatic proposal/review dispatch. */
export function usePlanningGovernancePanel(props: PlanningEditorOwner) {
  const { repo, tripId, expense, cohort } = props;
  const gate = useRef(props.assertCurrent),
    binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<Intent | null>(null);
  useLayoutEffect(() => {
    gate.current = props.assertCurrent;
  }, [props.assertCurrent]);
  const [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [blocked, setBlocked] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [context, setContext] = useState<PlanningProposalContext | null>(null),
    [list, setList] = useState<PlanningProposalList | null>(null),
    [proposalId, setProposalId] = useState(''),
    [detail, setDetail] = useState<PlanningProposal | null>(null),
    [confirmed, setConfirmed] = useState<string | null>(null),
    [persons, setPersons] = useState(''),
    [days, setDays] = useState(''),
    [note, setNote] = useState(''),
    [locked, setLocked] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    setEntries([]);
    setSelected(null);
    setBlocked(false);
    setLoading(true);
    setBusy(false);
    setExpired(false);
    setError('');
    setNotice('');
    setContext(null);
    setList(null);
    setProposalId('');
    setDetail(null);
    setConfirmed(null);
    setPersons('');
    setDays('');
    setNote('');
    setLocked(false);
    intent.current = null;
    flight.current = null;
    try {
      const baseline = parseExactExpenseState(expense),
        owner = captureWriteSession(),
        origin = getSupabaseUrl(),
        ids = repo.knownViews()?.ids,
        scope = repo.captureContext(baseline.trip_id, { revision: false });
      if (!ids || ids.uuid('trip', tripId) !== baseline.trip_id) throw planningGovernanceFailure();
      const check = () => {
        owner.assertCurrent();
        scope.assertCurrent();
        gate.current();
        if (
          !live ||
          !planningGovernanceQualificationEnabled() ||
          origin !== getSupabaseUrl() ||
          repo.knownViews()?.ids !== ids ||
          ids.uuid('trip', tripId) !== baseline.trip_id
        )
          throw planningGovernanceFailure();
      };
      const current = () => {
        try {
          check();
          return true;
        } catch {
          return false;
        }
      };
      const read = async () => {
        check();
        const snapshot = await readPlanningGovernanceJournal(owner);
        check();
        const rows = snapshot.entries
          .filter((e) => {
            const p = checkedPlanningGovernanceEntry(e).original;
            if (business(e).expense_id !== baseline.id) return false;
            if (e.row.tripId !== tripId || p.command.scope.trip_id !== baseline.trip_id)
              throw planningGovernanceFailure();
            return true;
          })
          .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
        const domains = originalCommandDomains(snapshot.meta);
        if (!domains) throw planningGovernanceFailure();
        return {
          entries: rows,
          blocked: Object.values(domains)
            .flat()
            .some((e) => e.state === 'pending' && !rows.some((r) => r.id === e.id)),
        };
      };
      const expire = () => {
        if (live) {
          live = false;
          setEntries([]);
          setSelected(null);
          setContext(null);
          setList(null);
          setDetail(null);
          setPersons('');
          setDays('');
          setNote('');
          setExpired(true);
          setBusy(false);
          setLoading(false);
        }
      };
      const observe = () => {
        if (!current()) expire();
      };
      const b: Binding = {
        expense: baseline,
        check,
        current,
        read,
        open: () =>
          createAuthenticatedPlanningGovernanceWorkspace(
            repo,
            { source: () => origin, disposed: () => !current(), canDispatch: planningGovernanceQualificationEnabled },
            tripId
          ),
        withdraw: async (e) => {
          const release = await acquireLocalOriginalLock(owner);
          try {
            check();
            if (!release) throw planningGovernanceFailure();
            return await withdrawPreparedPlanningGovernance(owner, e);
          } finally {
            release?.();
          }
        },
      };
      binding.current = b;
      const end = onPrivateSessionEnd(expire),
        actor = onFamilyActorChange(observe),
        changed = repo.subscribeContext(observe);
      void read().then(
        (s) => {
          if (current()) {
            setEntries(s.entries);
            setBlocked(s.blocked);
            setSelected((s.entries.find((e) => e.state === 'pending') ?? s.entries[0])?.id ?? null);
            setLoading(false);
          }
        },
        () => {
          if (current()) {
            setError('failed');
            setLoading(false);
          } else expire();
        }
      );
      return () => {
        live = false;
        end();
        actor();
        changed();
        binding.current = null;
      };
    } catch {
      setError('failed');
      setLoading(false);
      binding.current = null;
      return () => {
        live = false;
      };
    }
  }, [repo, tripId, expense, cohort]);
  const entry = entries.find((e) => e.id === selected),
    checked = entry ? checkedPlanningGovernanceEntry(entry) : null,
    pending = entries.some((e) => e.state === 'pending'),
    canStart = !pending && !blocked;
  const run = (work: (b: Binding) => Promise<void>) => {
    if (flight.current) return flight.current;
    const b = binding.current;
    if (!b?.current()) return Promise.resolve();
    setBusy(true);
    setError('');
    setNotice('');
    const promise = (async () => {
      try {
        b.check();
        await work(b);
      } catch {
        if (b.current()) setError('failed');
      } finally {
        if (b.current()) {
          try {
            const s = await b.read();
            b.check();
            setEntries(s.entries);
            setBlocked(s.blocked);
            const id = intent.current?.args.operation_id;
            if (id && s.entries.some((e) => e.id === id)) setSelected(id);
          } catch {
            if (b.current()) setError('failed');
          }
          if (b.current()) setBusy(false);
        }
      }
    })();
    flight.current = promise;
    void promise.then(() => {
      if (flight.current === promise) flight.current = null;
    });
    return promise;
  };
  const clearCurrent = () => {
    setContext(null);
    setDetail(null);
    setConfirmed(null);
  };
  const finish = async (w: Workspace, e: OriginalCommandEntry, b: Binding) => {
    await w.confirm(e, (value) => {
      b.check();
      setDetail(value.proposal);
      setList(value.list);
      setProposalId(value.list.pending.find((p) => p.expense_id === b.expense.id)?.proposal_id ?? '');
      setConfirmed(e.id);
      intent.current = null;
      setLocked(false);
    });
  };
  const ready = async (b: Binding) => {
    const s = await b.read();
    b.check();
    setEntries(s.entries);
    setBlocked(s.blocked);
    const held = s.entries.find((e) => e.state === 'pending');
    if (held) {
      setSelected(held.id);
      clearCurrent();
      return false;
    }
    if (s.blocked) throw planningGovernanceFailure();
    return true;
  };
  const send = (value: Intent) =>
    run(async (b) => {
      const owned = intent.current ?? structuredClone(value);
      intent.current = owned;
      setLocked(true);
      clearCurrent();
      const w = await b.open();
      b.check();
      const rows = await w.entries();
      b.check();
      let e = rows.find((r) => r.id === owned.args.operation_id);
      if (!e)
        e =
          owned.kind === 'propose'
            ? await w.prepareProposal(owned.args)
            : owned.kind === 'review'
              ? await w.prepareReview(owned.args)
              : await w.prepareWithdrawal(owned.args);
      b.check();
      setSelected(e.id);
      if (checkedPlanningGovernanceEntry(e).phase !== 'prepared') return;
      e = await w.submit(e);
      b.check();
      await finish(w, e, b);
    });
  return {
    entries,
    selected,
    loading,
    busy,
    expired,
    error,
    notice,
    context,
    list,
    proposalId,
    detail,
    confirmed,
    persons,
    days,
    note,
    locked,
    blocked,
    pending,
    canStart,
    phase: checked?.phase ?? null,
    original: checked?.original ?? null,
    edit: (field: 'persons' | 'days' | 'note', value: string) => {
      if (!busy && !locked && canStart) {
        if (field === 'note') setNote(value);
        else if (context) {
          if (field === 'persons') setPersons(value);
          else setDays(value);
        }
        setError('');
      }
    },
    select: (id: string) => {
      if (!busy) {
        setSelected(id);
        clearCurrent();
        setNote('');
        intent.current = null;
        setLocked(false);
        setError('');
        setNotice('');
      }
    },
    selectProposal: (id: string) => {
      if (!busy) {
        setProposalId(id);
        setDetail(null);
        setConfirmed(null);
        setNote('');
      }
    },
    loadForm: () =>
      run(async (b) => {
        if (!(await ready(b))) return;
        const w = await b.open(),
          c = await w.context(b.expense.id, {
            format: 'family.expense-planning-desired.v1',
            person_count: null,
            day_count: null,
          });
        b.check();
        if (expenseIdentity(c.business.financial.state) !== expenseIdentity(b.expense))
          throw planningGovernanceFailure();
        intent.current = null;
        setLocked(false);
        setSelected(null);
        setDetail(null);
        setConfirmed(null);
        setContext(c);
        setPersons(c.business.planning.desired.person_count?.toString() ?? '');
        setDays(c.business.planning.desired.day_count?.toString() ?? '');
      }),
    loadList: () =>
      run(async (b) => {
        const w = await b.open(),
          next = await w.list();
        b.check();
        setList(next);
        setDetail(null);
        setConfirmed(null);
        setProposalId(next.pending.find((p) => p.expense_id === b.expense.id)?.proposal_id ?? '');
      }),
    openProposal: () => {
      const id = proposalId;
      if (!id || !canStart) return Promise.resolve();
      return run(async (b) => {
        if (!(await ready(b))) return;
        const w = await b.open(),
          next = await w.detail(id);
        b.check();
        if (next.original_business.expense_id !== b.expense.id) throw planningGovernanceFailure();
        intent.current = null;
        setLocked(false);
        setSelected(null);
        setContext(null);
        setDetail(next);
        setConfirmed(null);
        setNote('');
      });
    },
    propose: () => {
      if (!context || busy || !canStart || locked) return Promise.resolve();
      let desired;
      try {
        desired = {
          format: 'family.expense-planning-desired.v1' as const,
          person_count: planningCountInput(persons),
          day_count: planningCountInput(days),
        };
      } catch {
        setError('invalid');
        return Promise.resolve();
      }
      return send({
        kind: 'propose',
        args: {
          operation_id: crypto.randomUUID(),
          expense_id: expense.id,
          desired,
          expected_business: structuredClone(context.business),
        },
      });
    },
    decide: (kind: 'approve' | 'reject' | 'withdraw') => {
      if (!detail || detail.resolution !== null || busy || !canStart || locked) return Promise.resolve();
      if (kind === 'withdraw' ? detail.author_person_id !== detail.scope.person_id : !detail.can_review)
        return Promise.resolve();
      const proposal = structuredClone(detail),
        operation_id = crypto.randomUUID();
      return kind === 'withdraw'
        ? send({ kind: 'withdraw', args: { operation_id, proposal } })
        : send({
            kind: 'review',
            args: { operation_id, proposal, accept: kind === 'approve', note: note.trim() || null },
          });
    },
    action: (kind: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw planningGovernanceFailure();
        clearCurrent();
        if (kind === 'withdraw') {
          await b.withdraw(expected);
          return;
        }
        const w = await b.open();
        b.check();
        const saved = kind === 'confirm' ? expected : await w[kind](expected);
        b.check();
        const phase = checkedPlanningGovernanceEntry(saved).phase;
        if (['proposed', 'committed', 'superseded'].includes(phase)) await finish(w, saved, b);
        else if (kind === 'inspect' && ['prepared', 'attempted', 'cancellation_pending'].includes(phase))
          setNotice('unknown');
      });
    },
  };
}
