// organize-imports-ignore
// sort-imports-ignore
import '../../../tests/helpers/familyPlannerCohort/state';
import '../../../tests/helpers/familyPlannerCohort/setup';
import { expect, it, vi } from 'vitest';
import { cohortState } from '../../../tests/helpers/familyPlannerCohort/state';
import { createFamilyPlannerCohort } from './plannerCohort';
it('keeps transport proposal controls absent from normal planner composition', () => {
  expect(cohortState.cohort.transportProposals).toBeUndefined();
});
it.each(['transportForms', 'completePlanner', 'bookingAllocations'] as const)(
  'refuses proposal composition without %s',
  (missing) => {
    const options = {
      source: () => cohortState.source,
      reportError: vi.fn(),
      transportForms: true,
      completePlanner: true,
      bookingAllocations: true,
      transportProposals: true,
    };
    options[missing] = false;
    expect(() => createFamilyPlannerCohort(cohortState.repo, options)).toThrow('coherent transport/allocation');
  }
);
it('exposes the optional complete port only in explicitly requested candidate composition', () => {
  const candidate = createFamilyPlannerCohort(cohortState.repo, {
    source: () => cohortState.source,
    reportError: vi.fn(),
    transportForms: true,
    completePlanner: true,
    bookingAllocations: true,
    transportProposals: true,
  });
  expect(candidate.transportProposals?.open).toBeTypeOf('function');
  expect(candidate.transportProposals?.openReview).toBeTypeOf('function');
  candidate.dispose();
  expect(cohortState.cohort.transportProposals).toBeUndefined();
});
