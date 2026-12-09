import { sourceDatabaseName } from '../../db/nativeDatabaseNames';
import type { ReadSession } from '../../sync/readSession';

export type CostsView = 'list' | 'table';
// Only a display choice. Never adopt the legacy global key or persist Trip/filter/financial data.
const prefix = 'family:costs-view:v1:';
const key = (session: ReadSession) => (sourceDatabaseName(session.db.name) ? prefix + session.db.name : null);
export function readCostsView(session: ReadSession): CostsView {
  session.assertCurrent();
  const name = key(session);
  let value: string | null = null;
  try {
    if (name) value = globalThis.localStorage.getItem(name);
  } catch {
    // Storage can be blocked; the mounted view still works.
  }
  session.assertCurrent();
  return value === 'table' ? 'table' : 'list';
}
export function saveCostsView(session: ReadSession, view: CostsView): void {
  session.assertCurrent();
  if (view !== 'list' && view !== 'table') throw Error('Invalid Costs view');
  const name = key(session);
  try {
    if (name) globalThis.localStorage.setItem(name, view);
  } catch {
    // Quota/private-mode failure must not prevent a mount-local choice.
  }
  session.assertCurrent();
}
