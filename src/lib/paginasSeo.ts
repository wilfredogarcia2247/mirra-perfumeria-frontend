import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import paginas from './paginasSeo.json';

// Título y descripción de cada página para Google, la vista previa al compartir y la pestaña del navegador.
// Los textos están en paginasSeo.json: los usa también servidor-tienda.mjs (lo que lee Google).
type Pagina = { titulo: string; descripcion: string };
const PAGINAS = paginas as Record<string, Pagina>;
const TITULO_SIMPLE = 'Mirra Perfumería'; // panel, rastreo, favoritos... (no van a Google)

export function tituloDeRuta(pathname: string): string {
  const ruta = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PAGINAS[ruta]?.titulo ?? TITULO_SIMPLE;
}

/** Pone el título de la pestaña según la página (va una vez en App, junto a ScrollToTop). */
export function TituloPagina() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    // /perfume/... lo maneja la tienda (título del perfume con la ficha abierta)
    if (pathname.startsWith('/perfume/')) return;
    document.title = tituloDeRuta(pathname);
  }, [pathname]);
  return null;
}
