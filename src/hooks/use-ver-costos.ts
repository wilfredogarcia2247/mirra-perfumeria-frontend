import { useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { esAdmin } from '@/components/ModuleProtectedRoute';

// Los costos solo los ve quien tiene "Contabilidad (ver todo)" (hoy el Admin). Decisión del dueño 2026-12-12.
// El servidor ya no se los manda a los demás; esto solo esconde las columnas y campos que quedarían vacíos.
export function usePuedeVerCostos(): boolean {
  const { token } = useAuth();
  const { hasPermission } = usePermissions();
  return useMemo(() => esAdmin(token) || hasPermission('contabilidad'), [token, hasPermission]);
}
