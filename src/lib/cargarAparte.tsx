import { lazy, type ComponentType } from 'react';
import { Loader2 } from 'lucide-react';

// Pantallas que se bajan aparte, solo cuando alguien entra (login y panel): la tienda no las descarga.
//
// Si los programadores publican una versión nueva mientras alguien tiene el panel abierto, la parte vieja
// ya no existe en el servidor y la descarga falla. En ese caso se recarga la página UNA vez
// (trae la versión nueva). Si vuelve a fallar (sin internet, por ejemplo), se muestra el error normal.
const CLAVE = 'mirra_recargado_por_version';

export function cargarAparte<T extends ComponentType<any>>(importar: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const modulo = await importar();
      try { sessionStorage.removeItem(CLAVE); } catch { /* sin almacenamiento */ }
      return modulo;
    } catch (error) {
      let yaRecargo = false;
      try { yaRecargo = sessionStorage.getItem(CLAVE) === '1'; } catch { /* sin almacenamiento */ }
      if (!yaRecargo) {
        try { sessionStorage.setItem(CLAVE, '1'); } catch { /* sin almacenamiento */ }
        window.location.reload();
        // Mientras recarga, no se muestra nada
        return { default: (() => null) as unknown as T };
      }
      throw error;
    }
  });
}

/** Lo que se ve un momento mientras se baja una pantalla del panel. */
export function CargandoPantalla() {
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-neutral-500" role="status">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      Cargando…
    </div>
  );
}
