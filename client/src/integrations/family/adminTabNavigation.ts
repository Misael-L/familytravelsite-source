import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { ADMIN_SURFACE_POLICIES, isAdminSurfaceVisible } from './legacy/pages/admin/adminSurfaces';
type Options = Parameters<typeof isAdminSurfaceVisible>[1];
function allowed(raw: string | null, options: Options) {
  return ADMIN_SURFACE_POLICIES.find((p) => p.id === raw && isAdminSurfaceVisible(p.id, options))?.id;
}
/** Keep a non-sensitive tab choice across private-view remounts; this grants no access. */
export function useAdminTabNavigation({ supabasePlane, mcpEnabled, devMode }: Options) {
  const [params, setParams] = useSearchParams();
  const active = allowed(params.get('tab'), { supabasePlane, mcpEnabled, devMode }) ?? 'users';
  const select = useCallback(
    (raw: string) => {
      const tab = allowed(raw, { supabasePlane, mcpEnabled, devMode });
      if (!tab) return;
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (tab === 'users') next.delete('tab');
          else next.set('tab', tab);
          return next;
        },
        { replace: true }
      );
    },
    [supabasePlane, mcpEnabled, devMode, setParams]
  );
  return [active, select] as const;
}
