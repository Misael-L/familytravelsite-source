import { routeFamilyInvitationCallback } from './invitationCallback';
import { getDataPlane } from './legacy/data/supabase/env';

// Run before App imports can capture the initial route or initialize Auth.
if (getDataPlane() === 'supabase') routeFamilyInvitationCallback();
