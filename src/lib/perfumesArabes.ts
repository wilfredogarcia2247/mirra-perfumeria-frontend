import type { Product } from '@/lib/types';
import datos from './perfumesArabes.json';

// Página "Perfumes inspirados en árabes" (/perfumes-arabes): la tienda con solo los perfumes inspirados en
// esas casas. No es una categoría de la base: sale de la casa de la ficha (o del nombre si no tiene).
// La lista de casas y los textos están en perfumesArabes.json: los usa también servidor-tienda.mjs.
export const RUTA_ARABES = datos.ruta;
export const SLUG_ARABES = 'arabes';
export const TITULO_ARABES = datos.titulo;
export const TEXTO_ARABES = datos.texto;

const limpio = (t: string) => ` ${t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

export function esArabe(p: Product): boolean {
  const texto = limpio(`${p.ficha?.casa ?? ''} ${p.name}`);
  return datos.casas.some((c) => texto.includes(` ${c} `));
}
