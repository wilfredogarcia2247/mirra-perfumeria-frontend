// Campaña "Sube de tamaño": el servidor la prende y la apaga (mirra-backend/services/regaloRollon.js).
// Si un perfume trae `sube_tamano`, la campaña está activa; `regalo` dice si alcanza para el roll-on de 7 ml
// que va con cada 100 ml. Aquí solo se muestra: el servidor decide y agrega el regalo al pedido.
import type { Product } from '@/lib/types';
import type { Presentacion } from '@/lib/catalog';
import { mlDe } from '@/lib/descuentoMayor';
import { avisoSinEsencia, type CartItem } from '@/hooks/use-cart';

const ML_COMPRA = 100;

const mlDeItem = (it: CartItem) => {
  const p = it.product as Product & { tamano?: { nombre?: string | null } };
  return mlDe(p?.tamano?.nombre);
};
const gramosDeItem = (it: CartItem) => {
  const p = it.product as Product & { tamano?: { esencia_g?: number | null } };
  return (Number(p?.tamano?.esencia_g) || 0) * (Number(it.qty) || 0);
};

/** Roll-on de regalo de cada línea del carrito (key -> cantidad): uno por frasco de 100 ml, si alcanza la esencia. */
export function regalosDelCarrito(items: CartItem[]): Map<string, number> {
  const regalos = new Map<string, number>();
  const quedan = new Map<string, number>(); // por perfume
  for (const it of items) {
    const regalo = it.product?.sube_tamano?.regalo;
    if (!regalo || it.product.agotado || mlDeItem(it) !== ML_COMPRA) continue;
    const id = String(it.product.id);
    if (!quedan.has(id)) {
      const libre = it.product.esencia_disponible_g;
      const usado = items.filter((x) => String(x.product?.id) === id).reduce((s, x) => s + gramosDeItem(x), 0);
      const caben = libre == null ? regalo.frascos : Math.floor((Number(libre) - usado) / regalo.esencia_g + 1e-9);
      quedan.set(id, Math.max(0, Math.min(regalo.frascos, caben)));
    }
    const n = Math.min(Number(it.qty) || 0, quedan.get(id)!);
    if (n > 0) { regalos.set(it.key, n); quedan.set(id, quedan.get(id)! - n); }
  }
  return regalos;
}

export type AvisoTamano =
  | { tipo: 'subir'; indice: number; ml: number; diferencia: number; regalo: boolean; masMl: number }
  | { tipo: 'incluye' };

/** Qué dice el aviso encima del botón Agregar para el tamaño elegido (null = nada que ofrecer). */
export function avisoTamano(product: Product, presentaciones: Presentacion[], elegida: number, carrito: CartItem[]): AvisoTamano | null {
  if (!product.sube_tamano || product.agotado) return null;
  const actual = presentaciones[elegida];
  const ml = mlDe(actual?.tamano?.nombre);
  if (!actual || actual.agotada || actual.precio == null || ml == null) return null;
  const comoItem = (p: Presentacion): CartItem => ({ key: 'elegido', product: { ...product, tamano: p.tamano } as Product, qty: 1 });
  const conRegalo = (p: Presentacion) => regalosDelCarrito([...carrito, comoItem(p)]).has('elegido');

  if (ml === ML_COMPRA) return conRegalo(actual) ? { tipo: 'incluye' } : null;
  if (ml !== 30 && ml !== 50) return null;
  // Ya lleva este perfume en 30 ml (quiere dos): no se le insiste con otro tamaño
  if (ml === 30 && carrito.some((it) => String(it.product?.id) === String(product.id) && mlDeItem(it) === 30)) return null;
  for (const destino of ml === 30 ? [50, ML_COMPRA] : [ML_COMPRA]) {
    const indice = presentaciones.findIndex((p) => mlDe(p.tamano?.nombre) === destino);
    const p = presentaciones[indice];
    if (!p || p.agotada || p.precio == null || p.precio <= actual.precio) continue;
    if (avisoSinEsencia(carrito, comoItem(p).product, 1)) continue;
    return { tipo: 'subir', indice, ml: destino, diferencia: p.precio - actual.precio, regalo: destino === ML_COMPRA && conRegalo(p), masMl: destino - ml };
  }
  return null;
}
