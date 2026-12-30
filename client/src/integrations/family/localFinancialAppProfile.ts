import removalProfile from './localCostsApp301Profile.json';
import copyProfile from './localCostsApp302CopyProfile.json';
import paymentsProfile from './localCostsApp302Profile.json';
import authorProfile from './localCostsApp303AuthorProfile.json';
import historyProfile from './localCostsApp303HistoryProfile.json';
import costsProfile from './localCostsAppProfile.json';
import coverProfile from './localTripCoverApp340Profile.json';
import tripDiscoveryProfile from './localTripDiscoveryApp328Profile.json';
import tripLinkProfile from './localTripLinkExportApp330Profile.json';
import tripMetadataProfile from './localTripMetadataApp327Profile.json';
import tripPeopleProfile from './localTripPeopleApp322Profile.json';
import sharingProfile from './localTripSharingApp343Profile.json';
/** Owned local whole-App qualification. This is configuration, never permission,
 * SQL admission, an alternate writer or a hosted release profile. */
const qualifications = {
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
} as const;
const fxQualifications = {
  ...qualifications,
  VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
} as const;
function selectedQualifications(profile: unknown) {
  return profile === sharingProfile.profile
    ? sharingProfile.qualifications
    : profile === coverProfile.profile
      ? coverProfile.qualifications
      : profile === tripLinkProfile.profile
        ? tripLinkProfile.qualifications
        : profile === tripDiscoveryProfile.profile
          ? tripDiscoveryProfile.qualifications
          : profile === tripMetadataProfile.profile
            ? tripMetadataProfile.qualifications
            : profile === tripPeopleProfile.profile
              ? tripPeopleProfile.qualifications
              : profile === historyProfile.profile
                ? historyProfile.qualifications
                : profile === authorProfile.profile
                  ? authorProfile.qualifications
                  : profile === copyProfile.profile
                    ? copyProfile.qualifications
                    : profile === paymentsProfile.profile
                      ? paymentsProfile.qualifications
                      : profile === removalProfile.profile
                        ? removalProfile.qualifications
                        : profile === costsProfile.profile
                          ? costsProfile.qualifications
                          : profile === 'expense-fx-v1'
                            ? fxQualifications
                            : qualifications;
}
export function localFinancialAppProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  const profile = env.VITE_FAMILY_LOCAL_APP_PROFILE;
  const selected = selectedQualifications(profile);
  if (
    ![
      'expense-receipts-v1',
      'expense-fx-v1',
      costsProfile.profile,
      removalProfile.profile,
      paymentsProfile.profile,
      copyProfile.profile,
      authorProfile.profile,
      historyProfile.profile,
      tripPeopleProfile.profile,
      tripMetadataProfile.profile,
      tripDiscoveryProfile.profile,
      tripLinkProfile.profile,
      coverProfile.profile,
      sharingProfile.profile,
    ].includes(String(profile)) ||
    env.VITE_DATA_PLANE !== 'supabase' ||
    env.VITE_SUPABASE_URL !== 'http://127.0.0.1:58071' ||
    env.VITE_FAMILY_CORE_WRITER_PROFILE ||
    Object.entries(selected).some(([key, value]) => env[key] !== value) ||
    Object.entries(env).some(
      ([key, value]) => /^VITE_FAMILY_.*_QUALIFICATION$/.test(key) && value && !(key in selected)
    )
  )
    return false;
  try {
    const url = new URL(site ?? '');
    return (
      url.origin === site &&
      url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      !url.username &&
      !url.password &&
      Number(url.port) >= 1024 &&
      Number(url.port) <= 65535
    );
  } catch {
    return false;
  }
}
