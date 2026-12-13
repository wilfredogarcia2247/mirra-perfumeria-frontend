import type { Product } from '@/lib/types';
import arabes from './perfumesArabes.json';
import nicho from './perfumesNicho.json';

// Páginas "Perfumes inspirados en árabes" (/perfumes-arabes) y "en nicho" (/perfumes-nicho): la tienda con solo
// los perfumes inspirados en esas casas. No son categorías de la base: salen de la casa de la ficha (o del
// nombre si no tiene). Las casas y los textos están en los .json: los usa también servidor-tienda.mjs
// (un .json nuevo va también en el Dockerfile).
export type SlugColeccion = 'arabes' | 'nicho';

export interface Coleccion {
  slug: SlugColeccion;
  ruta: string;
  titulo: string;
  pestana: string;
  texto: string;
  es: (p: Product) => boolean;
}

const limpio = (t: string) => ` ${t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

const crear = (slug: SlugColeccion, { casas, ...datos }: typeof arabes): Coleccion => ({
  slug,
  ...datos,
  es: (p) => {
    const texto = limpio(`${p.ficha?.casa ?? ''} ${p.name}`);
    return casas.some((c) => texto.includes(` ${c} `));
  },
});

export const COLECCIONES: Record<SlugColeccion, Coleccion> = {
  arabes: crear('arabes', arabes),
  nicho: crear('nicho', nicho),
};
