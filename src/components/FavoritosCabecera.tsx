import React, { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EVENTO_GLOBO, EVENTO_LATE, SLUG_FAVORITOS, hojaAbierta, useFavoritos } from '@/lib/favoritos';

// Corazón de "Mis favoritos" en la barra de arriba, al lado del carrito (maquetas/favoritos-acceso.html, opción C).
// - Número dorado como el del carrito (solo si hay favoritos); relleno oscuro si hay alguno.
// - Late cada vez que se guarda un perfume.
// - La primera vez que el cliente guarda uno sale un globito "Tus favoritos quedan aquí ♥" (una sola vez).
// - Al tocarlo lleva a la pestaña Mis favoritos (si está vacía, ahí se explica cómo guardar uno).
export default function FavoritosCabecera({ onAbrir }: { onAbrir?: () => void }) {
  const favoritos = useFavoritos();
  const navigate = useNavigate();
  const n = favoritos.size;
  const [late, setLate] = useState(0);
  const [globo, setGlobo] = useState(false);
  const esperas = useRef<number[]>([]);

  useEffect(() => {
    const latir = () => setLate((x) => x + 1);
    // El globito espera a que se cierre la ficha del perfume (si se guardó desde ahí)
    const mostrarGlobo = () => {
      let intentos = 0;
      const probar = () => {
        if (hojaAbierta() && intentos++ < 240) { esperas.current.push(window.setTimeout(probar, 500)); return; }
        setGlobo(true);
        setLate((x) => x + 1);
        esperas.current.push(window.setTimeout(() => setGlobo(false), 3500));
      };
      esperas.current.push(window.setTimeout(probar, 350));
    };
    window.addEventListener(EVENTO_LATE, latir);
    window.addEventListener(EVENTO_GLOBO, mostrarGlobo);
    return () => {
      window.removeEventListener(EVENTO_LATE, latir);
      window.removeEventListener(EVENTO_GLOBO, mostrarGlobo);
      esperas.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { setGlobo(false); onAbrir?.(); navigate(`/categoria/${SLUG_FAVORITOS}`, { state: { keepScroll: true } }); }}
        className="relative rounded-full p-2 text-mirra-tinta transition-colors hover:bg-mirra-crema [@media(max-width:359px)]:p-1.5"
        aria-label={n ? `Mis favoritos (${n})` : 'Mis favoritos'}
      >
        <Heart
          key={late}
          className={`h-5 w-5 md:h-6 md:w-6 ${n ? 'fill-mirra-tinta' : 'fill-transparent'} ${late ? 'animate-[latido_0.45s_ease]' : ''}`}
          strokeWidth={1.9}
        />
        {n > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-mirra-oro text-[10px] font-bold text-white md:h-5 md:w-5 md:text-xs">
            {n > 9 ? '9+' : n}
          </span>
        )}
      </button>
      {/* Globito de la primera vez, apuntando al corazón */}
      <div
        role="status"
        className={`pointer-events-none absolute right-1/2 top-full z-[60] mt-2 translate-x-[30px] whitespace-nowrap rounded-[10px] bg-mirra-tinta px-3 py-2 text-xs font-semibold text-[#f3e7d0] shadow-lg transition-all duration-300 ${globo ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'}`}
      >
        <span className="absolute -top-1 right-[24px] h-2.5 w-2.5 rotate-45 bg-mirra-tinta" />
        Tus favoritos quedan aquí ♥
      </div>
    </div>
  );
}
