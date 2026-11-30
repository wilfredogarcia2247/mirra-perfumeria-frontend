import React, { useState } from 'react';
import { Heart } from 'lucide-react';
import { useFavorito } from '@/lib/favoritos';

// Corazón para guardar un perfume en "Mis favoritos" (maquetas/favoritos.html).
// - tarjeta: redondo blanco arriba a la derecha de la foto (quien lo usa decide cuándo esconderlo)
// - ficha: redondo pequeño con borde, al lado de "Compartir"
// Vacío = no es favorito; relleno oscuro = favorito. Al marcarlo late una vez.
export default function BotonFavorito({ productId, variante, className = '' }: {
  productId: number; variante: 'tarjeta' | 'ficha'; className?: string;
}) {
  const { es, alternar } = useFavorito(productId);
  const [late, setLate] = useState(0);
  const estilo = variante === 'tarjeta'
    ? 'h-[34px] w-[34px] bg-white/95 shadow-[0_2px_8px_rgba(40,30,20,0.14)]'
    : 'h-8 w-8 border border-mirra-linea bg-white lg:h-[34px] lg:w-[34px]';
  return (
    <button
      type="button"
      aria-label={es ? 'Quitar de favoritos' : 'Guardar en favoritos'}
      aria-pressed={es}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (!es) setLate((n) => n + 1); alternar(); }}
      className={`flex shrink-0 items-center justify-center rounded-full text-mirra-tinta transition active:scale-90 ${estilo} ${className}`}
    >
      <Heart
        key={late}
        className={`${variante === 'tarjeta' ? 'h-[17px] w-[17px]' : 'h-[15px] w-[15px]'} ${late ? 'animate-[latido_0.35s_ease]' : ''} ${es ? 'fill-mirra-tinta' : 'fill-transparent'} transition-colors [@media(hover:hover)]:hover:text-mirra-oro`}
        strokeWidth={1.8}
      />
    </button>
  );
}
