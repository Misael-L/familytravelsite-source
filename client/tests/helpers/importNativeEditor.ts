import { familyImportFixture } from './familyImport';
import { createImportNativeEditorSimulation } from './importNativeEditorSimulation';
export async function importNativeEditorFixture(options: { transportProposals?: boolean } = {}) {
  return createImportNativeEditorSimulation(await familyImportFixture(), options);
}
export type ImportNativeEditorFixture = Awaited<ReturnType<typeof importNativeEditorFixture>>;
