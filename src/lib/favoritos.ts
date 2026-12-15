// Favoritos de la tienda (maqueta aprobada: maquetas/favoritos.html).
// Se guardan solo en este teléfono/navegador (localStorage), sin cuenta ni datos del cliente.
// Si cambia de teléfono o borra el navegador, la lista se pierde.
import { startTransition, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

const CLAVE = 'mirra_favoritos';
const EVENTO = 'mirra-favoritos';
// Corazón de arriba (Header): late al guardar uno; el globito "Tus favoritos quedan aquí" sale solo la 1ª vez
export const EVENTO_LATE = 'mirra-favoritos-late';
export const EVENTO_GLOBO = 'mirra-favoritos-globo';
const CLAVE_GLOBO = 'mirra_favoritos_globo_visto';
// La ficha del perfume tapa la página: mientras esté abierta el globito espera (ver Header)
export const hojaAbierta = () => Boolean(document.querySelector('[data-hoja-perfume]'));
// Dirección de la pestaña "Mis favoritos" (usa el mismo camino que Hombre / Mujer)
export const SLUG_FAVORITOS = 'favoritos';

export function leerFavoritos(): number[] {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE) || '[]');
    return Array.isArray(lista) ? lista.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

function guardar(lista: number[]) {
  try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch { /* navegador sin espacio o privado */ }
  // Avisa a las demás tarjetas, la ficha y las pestañas de esta misma página
  window.dispatchEvent(new Event(EVENTO));
}

// Avisa cuando cambia la lista (también si se cambia en otra pestaña del navegador)
function alCambiarFavoritos(refrescar: () => void) {
  const otraPestana = (e: StorageEvent) => { if (e.key === CLAVE) refrescar(); };
  window.addEventListener(EVENTO, refrescar);
  window.addEventListener('storage', otraPestana);
  return () => { window.removeEventListener(EVENTO, refrescar); window.removeEventListener('storage', otraPestana); };
}

// Lista de favoritos que se actualiza sola. sinPrisa (la lista de la tienda): primero se pinta el
// corazón que tocó el cliente y después se actualiza el resto de la página.
export function useFavoritos(sinPrisa = false): Set<number> {
  const [favs, setFavs] = useState(() => new Set(leerFavoritos()));
  useEffect(() => alCambiarFavoritos(() => {
    const nuevos = new Set(leerFavoritos());
    if (sinPrisa) startTransition(() => setFavs(nuevos)); else setFavs(nuevos);
  }), [sinPrisa]);
  return favs;
}

// Solo si este perfume es favorito: al tocar un corazón no se rehacen los de las demás tarjetas
function useEsFavorito(id: number): boolean {
  const [es, setEs] = useState(() => leerFavoritos().includes(id));
  useEffect(() => {
    const refrescar = () => setEs(leerFavoritos().includes(id));
    refrescar();
    return alCambiarFavoritos(refrescar);
  }, [id]);
  return es;
}

// Corazón de un perfume: si es favorito y cómo marcarlo/desmarcarlo (con aviso abajo y "Ver")
export function useFavorito(id: number) {
  const es = useEsFavorito(id);
  const navigate = useNavigate();
  const alternar = () => {
    const lista = leerFavoritos().filter((x) => x !== id);
    if (!es) lista.unshift(id);
    guardar(lista);
    if (!es) window.dispatchEvent(new Event(EVENTO_LATE));
    // Primera vez: el globito de arriba enseña dónde quedan (sin aviso abajo, salvo con la ficha abierta,
    // porque ahí el globito espera a que se cierre)
    let primera = false;
    try { primera = !es && !localStorage.getItem(CLAVE_GLOBO); if (primera) localStorage.setItem(CLAVE_GLOBO, '1'); } catch { /* sin espacio */ }
    if (primera) window.dispatchEvent(new Event(EVENTO_GLOBO));
    if (primera && !hojaAbierta()) return;
    if (es) toast('Quitado de tus favoritos', { duration: 2000 });
    // "Ver" lleva a la pestaña; si ya se está en ella no hace falta
    else if (window.location.pathname === `/categoria/${SLUG_FAVORITOS}`) toast('Guardado en tus favoritos', { duration: 2000 });
    else toast('Guardado en tus favoritos', {
      duration: 2500,
      action: { label: 'Ver', onClick: () => navigate(`/categoria/${SLUG_FAVORITOS}`, { state: { keepScroll: true } }) },
    });
  };
  return { es, alternar };
}
