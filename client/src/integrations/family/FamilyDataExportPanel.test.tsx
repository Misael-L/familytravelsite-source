import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { afterEach, expect, it, vi } from 'vitest';
import english from '../../../../family-shared/src/i18n/en/admin';
import { cleanup, render, screen } from '../../../tests/helpers/render';
import FamilyDataExportPanel from './legacy/pages/admin/FamilyDataExportPanel';
const model = vi.hoisted(() => ({
  snapshot: { jobs: [] as FamilyExportJob[] },
  canManage: true,
  loading: false,
  error: null,
  busy: false,
  active: false,
  fx: false,
  requestExport: vi.fn(),
  downloadExport: vi.fn(),
}));
vi.mock('./legacy/pages/admin/useFamilyExport', () => ({ useFamilyExport: () => model }));
vi.mock('./legacy/i18n', () => ({
  useTranslation: () => ({ locale: 'en-US', t: (key: string) => (english as Record<string, string>)[key] ?? key }),
}));
afterEach(() => {
  cleanup();
  model.snapshot.jobs = [];
  model.fx = false;
});
const job = (v: number, error: string | null = null) =>
  ({
    id: String(v),
    status: error ? 'failed' : 'completed',
    schemaVersion: v,
    requestedByPersonId: 'person',
    byteSize: 100,
    sha256: 'a'.repeat(64),
    rowCounts: {},
    errorCode: error,
    attemptCount: 1,
    expiresAt: null,
    createdAt: null,
    completedAt: null,
  }) as FamilyExportJob;
it.each([16, 17])(
  'describes retained financial format%s artifacts even when a new request is not qualified',
  (version) => {
    model.snapshot.jobs = [job(1), job(version)];
    render(<FamilyDataExportPanel />);
    expect(
      screen.getAllByText('Includes saved conversion rates, their provenance, and your financial history.')
    ).toHaveLength(1);
  }
);
it.each(['artifact_too_large', 'internal_test_diagnostic'])('shows a user-facing export failure for %s', (error) => {
  model.snapshot.jobs = [job(16, error)];
  render(<FamilyDataExportPanel />);
  expect(screen.queryByText(error)).not.toBeInTheDocument();
  expect(
    screen.getByText(
      error === 'artifact_too_large'
        ? String(english['admin.familyExport.tooLarge'])
        : String(english['admin.familyExport.requestError'])
    )
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
});
