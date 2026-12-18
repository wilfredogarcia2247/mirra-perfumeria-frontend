import { useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { esAdmin } from '@/components/ModuleProtectedRoute';

// Corregir pagos ya anotados: Admin o quien tenga el permiso "Corregir pagos" (decisión del dueño 2026-12-18:
// la tienda principal sí; otras sucursales, no). El servidor también lo revisa.
export function usePuedeCorregirPagos(): boolean {
  const { token } = useAuth();
  const { hasPermission } = usePermissions();
  return useMemo(() => esAdmin(token) || hasPermission('pagos_editar'), [token, hasPermission]);
}
