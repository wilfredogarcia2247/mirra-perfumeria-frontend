import type { ConfigDescuentoMayor } from '@/integrations/api';
import { mlDe } from './descuentoMayor';

// Página "Perfumes al mayor" (/perfumes-al-mayor): precio de cada tamaño según el catálogo.
export const RUTA_AL_MAYOR = '/perfumes-al-mayor';

export type PrecioTamano = { ml: number; precio: number };

type ItemCatalogo = { formulas?: { nombre?: string | null; precio_venta?: number | string | null }[] };

// El precio más usado de cada tamaño que cuenta para el descuento. Un tamaño que casi ningún perfume tiene
// (p. ej. un solo 60 ml) no se muestra. Igual que preciosAlMayor de servidor-tienda.mjs.
export function preciosPorTamano(items: ItemCatalogo[], config: ConfigDescuentoMayor): PrecioTamano[] {
  const cuentan = new Set(config.tamanos_ml.map(Number));
  const porTamano = new Map<number, Map<number, number>>();
  for (const item of items) {
    for (const f of item.formulas || []) {
      const ml = mlDe(f.nombre);
      const precio = Number(f.precio_venta);
      if (ml == null || !cuentan.has(ml) || !(precio > 0)) continue;
      const veces = porTamano.get(ml) ?? new Map<number, number>();
      veces.set(precio, (veces.get(precio) ?? 0) + 1);
      porTamano.set(ml, veces);
    }
  }
  const minimo = items.length / 4;
  return [...porTamano]
    .filter(([, veces]) => [...veces.values()].reduce((s, n) => s + n, 0) >= minimo)
    .map(([ml, veces]) => ({ ml, precio: [...veces].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.ml - b.ml);
}
