import { expect, it, vi } from 'vitest';
import { workspaceFixture } from '../../../tests/helpers/familyStayWorkspace';
import { stayDraft } from './stayWorkspaceModel';
import { clearStayWorkspaceNavigation, stayWorkspaceNavigation } from './stayWorkspaceNavigation';
import type { StayWorkspaceData, StayWorkspacePort } from './stayWorkspacePort';
import { launchedStaySelection } from './stayWorkspaceSelection';
const fixture = () => {
  const f = workspaceFixture();
  return { ...f, data: { view: f.view, choices: f.choices, retained: [], problem: '' } as StayWorkspaceData };
};
it('keeps one active dialog and notifies subscribers without replacing an edit', () => {
  const port = {} as StayWorkspacePort,
    nav = stayWorkspaceNavigation(port),
    listener = vi.fn();
  const stop = nav.subscribe(listener),
    launch = { action: 'browse' as const, current: () => true };
  nav.open(launch);
  expect(nav.get()).toBe(launch);
  expect(() => nav.open(launch)).toThrow('Close the open');
  expect(nav.get()).toBe(launch);
  clearStayWorkspaceNavigation(port);
  expect(nav.get()).toBeNull();
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
});
it('isolates ports and refuses an ended opening before publishing it', () => {
  const a = stayWorkspaceNavigation({} as StayWorkspacePort),
    b = stayWorkspaceNavigation({} as StayWorkspacePort);
  expect(() => a.open({ action: 'browse', current: () => false })).toThrow('ended');
  expect(a.get()).toBeNull();
  a.open({ action: 'browse', current: () => true });
  expect(b.get()).toBeNull();
});
it.each(['save', 'trash'] as const)(
  'opens the exact observed %s target rather than rebasing a changed card',
  (action) => {
    const f = fixture(),
      launch = { action, row: structuredClone(f.row), current: () => true };
    expect(launchedStaySelection(launch, f.data)).toEqual({ action, row: f.row });
    f.data.view.stays[0].fields.notes = 'Changed elsewhere';
    expect(() => launchedStaySelection(launch, f.data)).toThrow('selected lodging changed');
  }
);
it('refuses an ended, removed or superseded target', () => {
  const f = fixture();
  expect(() => launchedStaySelection({ action: 'browse', current: () => false }, f.data)).toThrow(
    'original lodging view changed'
  );
  const row = structuredClone(f.row);
  f.data.view.stays = [];
  expect(() => launchedStaySelection({ action: 'save', row, current: () => true }, f.data)).toThrow(
    'selected lodging changed'
  );
});
it('starts a new lodging at the selected numbered day and next day without inventing dates', () => {
  const f = fixture(),
    dayId = f.choices.days[1].id;
  expect(
    launchedStaySelection({ action: 'create', revision: f.view.revision, dayId, current: () => true }, f.data)
  ).toEqual({ action: 'create', dayId });
  expect(stayDraft(f.choices, undefined, dayId)).toMatchObject({
    arrivalDay: dayId,
    departureDay: f.choices.days[2].id,
    arrivalDate: '',
    departureDate: '',
  });
});
it('refuses a new stay whose selected day or Trip revision changed', () => {
  const f = fixture();
  for (const args of [{ revision: f.view.revision + 1 }, { revision: f.view.revision, dayId: crypto.randomUUID() }])
    expect(() => launchedStaySelection({ action: 'create', ...args, current: () => true }, f.data)).toThrow(
      'selected lodging day changed'
    );
  expect(() => stayDraft(f.choices, undefined, crypto.randomUUID())).toThrow('selected lodging day changed');
});
