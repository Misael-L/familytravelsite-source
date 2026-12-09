import type { ExactExpenseState as ExpenseState } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity, parseExactExpenseState } from '@family/backend/lib/costs/expenseContract';
import { planningCountInput } from '@family/backend/lib/costs/expensePlanning';
import type { ExpensePlanningContext } from '@family/backend/lib/costs/expensePlanningContext';
import { useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { onFamilyActorChange } from './actorEvents';
import { createAuthenticatedExpensePlanningWorkspace } from './authenticatedExpensePlanningWorkspace';
import {
  checkedExpensePlanningEntry,
  readExpensePlanningJournal,
  withdrawPreparedExpensePlanning,
} from './expensePlanningJournal';
import { expensePlanningFailure } from './expensePlanningOriginal';
import { expensePlanningQualificationEnabled } from './expensePlanningQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
export type PlanningEditorOwner = {
  repo: FamilyFrontendRepository;
  tripId: number;
  expense: ExpenseState;
  cohort: object;
  assertCurrent(): void;
};
type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpensePlanningWorkspace>>;
type Binding = {
  expense: ExpenseState;
  check(): void;
  current(): boolean;
  read(): Promise<OriginalCommandEntry[]>;
  open(): Promise<Workspace>;
  withdraw(e: OriginalCommandEntry): Promise<unknown>;
};
/** The owning Costs cohort and exact financial row remain fences; no global cache is written. */
export function useExpensePlanningEditor(props: PlanningEditorOwner) {
  const { repo, tripId, expense, cohort } = props;
  const gate = useRef(props.assertCurrent),
    binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<{
      operation_id: string;
      expense_id: string;
      desired: { format: 'family.expense-planning-desired.v1'; person_count: number | null; day_count: number | null };
      expected_context: ExpensePlanningContext;
    } | null>(null);
  useLayoutEffect(() => {
    gate.current = props.assertCurrent;
  }, [props.assertCurrent]);
  const [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [current, setCurrent] = useState<ExpensePlanningContext | null>(null),
    [persons, setPersons] = useState(''),
    [days, setDays] = useState('');
  useLayoutEffect(() => {
    let live = true;
    setEntries([]);
    setSelected(null);
    setLoading(true);
    setBusy(false);
    setExpired(false);
    setError('');
    setNotice('');
    setCurrent(null);
    setPersons('');
    setDays('');
    intent.current = null;
    flight.current = null;
    try {
      const baseline = parseExactExpenseState(expense),
        owner = captureWriteSession(),
        origin = getSupabaseUrl(),
        ids = repo.knownViews()?.ids,
        context = repo.captureContext(baseline.trip_id, { revision: false });
      if (!ids || ids.uuid('trip', tripId) !== baseline.trip_id) throw expensePlanningFailure();
      const check = () => {
        owner.assertCurrent();
        context.assertCurrent();
        gate.current();
        if (
          !live ||
          !expensePlanningQualificationEnabled() ||
          origin !== getSupabaseUrl() ||
          repo.knownViews()?.ids !== ids ||
          ids.uuid('trip', tripId) !== baseline.trip_id
        )
          throw expensePlanningFailure();
      };
      const isCurrent = () => {
        try {
          check();
          return true;
        } catch {
          return false;
        }
      };
      const read = async () => {
        check();
        const result = await readExpensePlanningJournal(owner);
        check();
        return result.entries
          .filter((e) => {
            const p = checkedExpensePlanningEntry(e).original;
            if (p.command.expense_id !== baseline.id) return false;
            if (e.row.tripId !== tripId || p.command.scope.trip_id !== baseline.trip_id) throw expensePlanningFailure();
            return true;
          })
          .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
      };
      const expire = () => {
        if (live) {
          live = false;
          setEntries([]);
          setSelected(null);
          setCurrent(null);
          setPersons('');
          setDays('');
          setExpired(true);
          setBusy(false);
          setLoading(false);
        }
      };
      const observe = () => {
        if (!isCurrent()) expire();
      };
      const b: Binding = {
        expense: baseline,
        check,
        current: isCurrent,
        read,
        open: () =>
          createAuthenticatedExpensePlanningWorkspace(
            repo,
            { source: () => origin, disposed: () => !isCurrent(), canDispatch: expensePlanningQualificationEnabled },
            tripId
          ),
        withdraw: async (e) => {
          const release = await acquireLocalOriginalLock(owner);
          try {
            check();
            if (!release) throw expensePlanningFailure();
            return await withdrawPreparedExpensePlanning(owner, e);
          } finally {
            release?.();
          }
        },
      };
      binding.current = b;
      const privateEnd = onPrivateSessionEnd(expire),
        actor = onFamilyActorChange(observe),
        changed = repo.subscribeContext(observe);
      void read().then(
        (rows) => {
          if (isCurrent()) {
            setEntries(rows);
            setSelected((rows.find((e) => e.state === 'pending') ?? rows[0])?.id ?? null);
            setLoading(false);
          }
        },
        () => {
          if (isCurrent()) {
            setError('failed');
            setLoading(false);
          } else expire();
        }
      );
      return () => {
        live = false;
        privateEnd();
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
    checked = entry ? checkedExpensePlanningEntry(entry) : null;
  const run = (work: (b: Binding) => Promise<void>) => {
    if (flight.current !== null) return flight.current;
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
            const rows = await b.read();
            b.check();
            setEntries(rows);
            if (intent.current && rows.some((e) => e.id === intent.current?.operation_id))
              setSelected((id) => id ?? intent.current?.operation_id ?? null);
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
  const accept = (value: ExpensePlanningContext, b: Binding) => {
    b.check();
    if (expenseIdentity(value.money.state) !== expenseIdentity(b.expense)) throw expensePlanningFailure();
    setCurrent(value);
    setPersons(value.planning.desired.person_count?.toString() ?? '');
    setDays(value.planning.desired.day_count?.toString() ?? '');
  };
  const finish = async (w: Workspace, e: OriginalCommandEntry, b: Binding) => {
    await w.confirm(e, (value) => accept(value, b));
  };
  return {
    entries,
    selected,
    loading,
    busy,
    expired,
    error,
    notice,
    current,
    persons: checked && !current ? (checked.original.command.context.desired.person_count?.toString() ?? '') : persons,
    days: checked && !current ? (checked.original.command.context.desired.day_count?.toString() ?? '') : days,
    phase: checked?.phase ?? null,
    edit: (field: 'persons' | 'days', value: string) => {
      if (!busy && !checked && current) {
        if (field === 'persons') setPersons(value);
        else setDays(value);
        setError('');
      }
    },
    select: (id: string) => {
      if (!busy) {
        setSelected(id);
        setCurrent(null);
        intent.current = null;
        setError('');
        setNotice('');
      }
    },
    another: () => {
      if (!busy && !entries.some((e) => e.state === 'pending')) {
        setSelected(null);
        setCurrent(null);
        setPersons('');
        setDays('');
        intent.current = null;
        setError('');
        setNotice('');
      }
    },
    load: () =>
      run(async (b) => {
        const rows = await b.read();
        b.check();
        setEntries(rows);
        const held = rows.find((e) => e.state === 'pending');
        if (held) {
          setSelected(held.id);
          setCurrent(null);
          return;
        }
        intent.current = null;
        const w = await b.open();
        accept(await w.readCurrent(b.expense.id), b);
      }),
    save: () => {
      if (!current || checked || busy || !current.money.authority.direct) return Promise.resolve();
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
      return run(async (b) => {
        const w = await b.open();
        b.check();
        const rows = await w.entries();
        b.check();
        let e = intent.current ? rows.find((x) => x.id === intent.current?.operation_id) : undefined;
        if (!e) {
          intent.current = {
            operation_id: intent.current?.operation_id ?? crypto.randomUUID(),
            expense_id: b.expense.id,
            desired,
            expected_context: structuredClone(current),
          };
          e = await w.prepare(structuredClone(intent.current));
        }
        setSelected(e.id);
        setCurrent(null);
        if (checkedExpensePlanningEntry(e).phase !== 'prepared') return;
        e = await w.submit(e);
        await finish(w, e, b);
      });
    },
    action: (kind: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw expensePlanningFailure();
        setCurrent(null);
        if (kind === 'withdraw') {
          await b.withdraw(expected);
          return;
        }
        const w = await b.open();
        b.check();
        const saved = kind === 'confirm' ? expected : await w[kind](expected);
        const p = checkedExpensePlanningEntry(saved).phase;
        if (p === 'committed') await finish(w, saved, b);
        else if (kind === 'inspect' && ['prepared', 'attempted', 'cancellation_pending'].includes(p))
          setNotice('unknown');
      });
    },
  };
}
