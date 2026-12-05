import { currentPlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import { familyCanDo } from './uiPermissions';
// organize-imports-ignore
// Original SDK fixtures must load before cohort imports.
import '../../../tests/helpers/familyPlannerCohort/state';
import { expect, it } from 'vitest';
import { cohortState } from '../../../tests/helpers/familyPlannerCohort/state';
import { createTestPlannerCohort } from '../../../tests/helpers/familyPlannerCohort/setup';
import { currentPlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { plannerActionAvailable } from './plannerActionAvailability';
it('ordinary bootstrap leaves file writes closed and installs the retained port only for the explicit candidate', () => {
  expect(currentPlannerFileUploadPort()).toBeNull();
  expect(plannerActionAvailable('file_upload')).toBe(false);
  cohortState.release();
  const candidate = createTestPlannerCohort({ fileUploadRecovery: true });
  const release = candidate.install();
  try {
    expect(currentPlannerFileUploadPort()).toBe(candidate.fileUploads);
    expect(plannerActionAvailable('file_upload')).toBe(true);
    expect(plannerActionAvailable('file_edit')).toBe(false);
    expect(plannerActionAvailable('file_delete')).toBe(false);
  } finally {
    release();
  }
  expect(currentPlannerFileUploadPort()).toBeNull();
});

it('file commands require the complete planner candidate and dispose their installed port',()=>{
 cohortState.release();expect(()=>createTestPlannerCohort({fileCommands:true})).toThrow('complete planner');
 const candidate=createTestPlannerCohort({completePlanner:true,fileCommands:true});const release=candidate.install();
 try{expect(currentPlannerFileCommandPort()).toBe(candidate.fileCommands);expect(plannerActionAvailable('file_edit')).toBe(true);expect(plannerActionAvailable('file_delete')).toBe(false);}
 finally{release();}
 expect(currentPlannerFileCommandPort()).toBeNull();expect(plannerActionAvailable('file_edit')).toBe(false);
});
it.each([['published','direct',true],['published','propose',false],['published','deny',false],['myDraft','direct',false]])('file metadata permission is published Direct only: %s %s',(layer,outcome,expected)=>{
 const controller={isCurrent:()=>true,supportsAction:()=>true,gov:{layer,canMutate:true,actionOutcomes:{'trip.files.metadata':outcome}}};
 expect(familyCanDo('file_edit',controller as never)).toBe(expected);
});
