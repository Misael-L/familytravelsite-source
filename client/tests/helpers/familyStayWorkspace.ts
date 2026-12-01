import { stayManagementView } from '../../src/integrations/family/stayChangeContract';
import type { StayWorkspaceChoices } from '../../src/integrations/family/stayWorkspacePort';
import { stayTestId as id, stayWebsiteFixture } from './familyStayManagement';
export function workspaceFixture() {
  const f = stayWebsiteFixture(),
    view = stayManagementView.parse(f.view);
  const dates = f.intent.stay.dates;
  if (dates.kind !== 'trip_days') throw new Error('Synthetic numbered stay required');
  const choices: StayWorkspaceChoices = {
    revision: view.revision,
    locations: [
      { id: f.intent.stay.location_id, name: 'Manual lodging', source: { kind: 'manual', id: null }, time_zone: null },
    ],
    days: [
      { ...dates.arrival, civil_day: dates.arrival.civil_day ?? null, title: null },
      { id: id(67), day_index: 2, civil_day: null, title: 'Second day' },
      { ...dates.departure, civil_day: dates.departure.civil_day ?? null, title: null },
    ],
    hotels: [{ id: id(68), title: 'Existing manual hotel', hotel_id: null, linked_stay_id: null }],
  };
  return { f, view, choices, row: view.stays[0] };
}
