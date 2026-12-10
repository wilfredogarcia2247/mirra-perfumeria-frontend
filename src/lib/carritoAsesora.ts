// Carrito armado por la asesora de WhatsApp (mirra-asesora): /?carrito=1406x1.198x2
// Cada parte es "id del tamaño (fórmula) x cantidad". El enlace NO lleva precios:
// salen del catálogo al abrir la página, igual que si el cliente agregara cada perfume.
import type { Product } from '@/lib/types';
import { presentacionesDe } from '@/lib/catalog';
import { nombreTienda } from '@/lib/fichaTienda';
import { avisoSinEsencia, type CartItem } from '@/hooks/use-cart';

const MAX_LINEAS = 20;
const MAX_CANTIDAD = 50;

export type LineaEnlace = { tamanoId: string; qty: number };

export function leerEnlaceCarrito(texto: string | null | undefined): LineaEnlace[] {
  const lineas: LineaEnlace[] = [];
  for (const parte of String(texto || '').split(/[.,;_\s]+/)) {
    const m = /^(\d{1,9})x(\d{1,3})$/i.exec(parte.trim());
    if (!m) continue;
    const qty = Math.min(MAX_CANTIDAD, Number(m[2]));
    if (!(qty >= 1)) continue;
    const igual = lineas.find((l) => l.tamanoId === m[1]);
    if (igual) igual.qty = Math.min(MAX_CANTIDAD, igual.qty + qty);
    else if (lineas.length < MAX_LINEAS) lineas.push({ tamanoId: m[1], qty });
  }
  return lineas;
}

// faltan: lo que no se pudo poner completo (agotado, sin esencia suficiente o ya no está en la tienda);
// eso no entra al carrito o entra con lo que alcanza
export function armarCarritoAsesora(lineas: LineaEnlace[], catalogo: Product[]) {
  const items: { product: Product; qty: number }[] = [];
  const faltan: string[] = [];
  for (const linea of lineas) {
    let producto: Product | null = null;
    let pres: ReturnType<typeof presentacionesDe>[number] | null = null;
    for (const p of catalogo) {
      const encontrada = presentacionesDe(p).find((pr) => String(pr.tamano?.id) === linea.tamanoId);
      if (encontrada) { producto = p; pres = encontrada; break; }
    }
    if (!producto || !pres) { faltan.push('Un perfume que ya no está en la tienda'); continue; }
    // "Orquídea Dulce de 50 ml" (nombre Mirra, sin el número de la tienda)
    const nombre = `${nombreTienda(producto).replace(/^\s*\d+\.\s*/, '')} de ${pres.label}`;
    const agotado = Boolean(producto.agotado) || pres.agotada || pres.precio == null;
    const product = { ...producto, tamano: pres.tamano, precio_snapshot: pres.precio ?? undefined, agotado } as Product;
    // Lo agotado no entra al carrito (no suma al total ni al descuento): solo se avisa
    if (agotado) { faltan.push(`${nombre} se agotó`); continue; }
    // No pedir más frascos de los que alcanza la esencia (los tamaños de un perfume comparten esencia)
    const enCarrito: CartItem[] = items.map((it, i) => ({ key: `asesora-${i}`, product: it.product, qty: it.qty }));
    let qty = linea.qty;
    while (qty > 0 && avisoSinEsencia(enCarrito, product, qty)) qty -= 1;
    if (qty === 0) { faltan.push(`${nombre} se agotó`); continue; }
    if (qty < linea.qty) faltan.push(`${nombre}: solo quedan ${qty}`);
    items.push({ product, qty });
  }
  return { items, faltan };
}
