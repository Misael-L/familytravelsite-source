import type { StayWorkspacePort, StayWorkspaceRow } from './stayWorkspacePort';
export type StayWorkspaceLaunch = { current: () => boolean } & (
  | { action: 'browse' }
  | { action: 'create'; revision: number; dayId?: string }
  | { action: 'save' | 'trash'; row: StayWorkspaceRow }
);
function navigation() {
  let value: StayWorkspaceLaunch | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    get: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: (next: StayWorkspaceLaunch) => {
      if (value) throw new Error('Close the open lodging dialog before starting another lodging action.');
      if (!next.current()) throw new Error('The original lodging view ended. Reopen the current Trip.');
      value = next;
      notify();
    },
    clear: () => {
      value = null;
      notify();
    },
  };
}
const bindings = new WeakMap<StayWorkspacePort, ReturnType<typeof navigation>>();
export function stayWorkspaceNavigation(port: StayWorkspacePort) {
  let binding = bindings.get(port);
  if (!binding) {
    binding = navigation();
    bindings.set(port, binding);
  }
  return binding;
}
export function clearStayWorkspaceNavigation(port: StayWorkspacePort) {
  bindings.get(port)?.clear();
}
