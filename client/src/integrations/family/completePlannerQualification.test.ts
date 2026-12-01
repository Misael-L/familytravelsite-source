import { afterEach, expect, it, vi } from 'vitest';
import { completePlannerQualificationEnabled } from './completePlannerQualification';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => import.meta.env.VITE_SUPABASE_URL }));
const env = { VITE_DATA_PLANE: 'supabase', VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION: 'local-complete-v1' };
afterEach(() => vi.unstubAllEnvs());
it('only opts the ordinary bootstrap into the explicitly marked owned loopback candidate', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:59840');
  expect(completePlannerQualificationEnabled(env, 'http://127.0.0.1:35000')).toBe(true);
});
it.each([
  'https://example.invalid',
  'http://127.0.0.1:59839',
  'http://127.0.0.1:59951',
  'http://localhost:59840',
  'http://user@127.0.0.1:59840',
  'http://127.0.0.1:59840/path',
  'http://127.0.0.1:59840/?x=1',
])('refuses unqualified API source %s', (source) => {
  vi.stubEnv('VITE_SUPABASE_URL', source);
  expect(completePlannerQualificationEnabled(env, 'http://127.0.0.1:35000')).toBe(false);
});
it.each(['https://site.invalid', 'https://127.0.0.1:35000', 'http://localhost:35000', 'http://127.0.0.1:80'])(
  'refuses unqualified website %s',
  (site) => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:59840');
    expect(completePlannerQualificationEnabled(env, site)).toBe(false);
  }
);
it('does not grant admission to default, hosted, wrong-marker, wrong-data-plane or mixed release profiles', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:59840');
  for (const e of [
    {},
    { ...env, VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION: 'true' },
    { ...env, VITE_DATA_PLANE: 'sqlite' },
    { ...env, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-core-v1' },
  ])
    expect(completePlannerQualificationEnabled(e, 'http://127.0.0.1:35000')).toBe(false);
});
