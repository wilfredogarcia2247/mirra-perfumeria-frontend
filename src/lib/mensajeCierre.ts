// Mensaje del cierre diario para el grupo de WhatsApp (2026-12-18), con el mismo formato que la tienda armaba a mano.
// Los números vienen del cierre (backend /pedidos-venta/cierre-diario: presentaciones, regalías, por_cobrar,
// cuadre y mensaje = services/mensajeCierre.js). "Disponible en caja y bancos" queda en blanco para escribirlo.

type Presentacion = { presentacion: string; unidades: number };

const bsTxt = (v: number) => Number(v || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdTxt = bsTxt;
const tasaTxt = (v: number) => Number(v || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

const BASICOS = ['7ml', '30ml', '50ml', '100ml'];

/** 7, 30, 50 y 100 ml siempre (con 0 si no hubo); otros tamaños solo si hubo. */
function lineasTamanos(lista: Presentacion[] | undefined, siempre = true): string[] {
  const mapa = new Map((lista || []).map((p) => [p.presentacion, Number(p.unidades) || 0]));
  const tamanos = siempre ? [...BASICOS] : [];
  for (const p of lista || []) if (!tamanos.includes(p.presentacion) && p.presentacion !== 'Sin presentación') tamanos.push(p.presentacion);
  tamanos.sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b));
  return tamanos.filter((t) => siempre || (mapa.get(t) || 0) > 0).map((t) => `* ${t}: ${mapa.get(t) || 0}`);
}

export function armarMensajeCierre(close: any, fecha: string): string | null {
  const m = close?.mensaje;
  if (!m) return null;
  const [a, mes, d] = fecha.split('-');
  const c = m.cobros || {};
  const ad = m.adicionales || {};
  const tasa = Number(m.tasa_dia) || 0;
  const divisas = tasa > 0 ? Number(c.total_bs || 0) / tasa : 0;
  const totalUsd = divisas + Number(c.cashea_usd || 0) + Number(c.efectivo_usd || 0) + Number(c.binance_usd || 0) + Number(c.otros_usd || 0);
  const totalAdicionalesBs = Number(ad.bolsas?.bs || 0) + Number(ad.llaveros?.bs || 0) + Number(ad.otros?.bs || 0);
  const totalGastos = Number(m.gastos?.envios_bs || 0) + Number(m.gastos?.delivery_bs || 0);
  const unidades = (close.presentaciones || []).reduce((s: number, p: Presentacion) => s + (Number(p.unidades) || 0), 0);
  const regalias = lineasTamanos(close.regalias?.presentaciones, false);
  const pc = close.por_cobrar || {};
  const pagosPC = m.pagos_por_cobrar || {};
  const pendiente = m.por_cobrar_pendiente || {};

  const l: string[] = [];
  l.push(`🧾 *CIERRE DIARIO – ${d}/${mes}/${a}* 📌`, '');
  l.push(`*Tasa BCV del día: ${tasa ? tasaTxt(tasa) : '—'} Bs*`, '');
  l.push('🔹 *Presentaciones vendidas:*', ...lineasTamanos(close.presentaciones), '');
  l.push('🛍️ *Adicionales:*', `* Bolsas: ${ad.bolsas?.uds || 0} uds`, `* Llaveros: ${ad.llaveros?.uds || 0} uds`);
  if (ad.otros?.uds) l.push(`* Otros: ${ad.otros.uds} uds`);
  l.push('');
  l.push('💳 *Cobros en bolívares:*', `* Punto de venta: ${bsTxt(c.punto_bs)} Bs`, `* Pago móvil: ${bsTxt(c.pago_movil_bs)} Bs`, `* Efectivo Bs: ${bsTxt(c.efectivo_bs)} Bs`);
  if (Number(c.otros_bs) > 0) l.push(`* Otros: ${bsTxt(c.otros_bs)} Bs`);
  l.push('');
  l.push('💵 *Conversion a divisas:*', `* Divisas ($): ${usdTxt(divisas)} $`, `* Cashea financiado: ${usdTxt(c.cashea_usd)} $`, `* Efectivo ($): ${usdTxt(c.efectivo_usd)} $`, `* Binance ($): ${usdTxt(c.binance_usd)} $`);
  if (Number(c.otros_usd) > 0) l.push(`* Otros ($): ${usdTxt(c.otros_usd)} $`);
  l.push('');
  l.push('📦 *Gastos:*', `* MRW / Zoom: ${bsTxt(m.gastos?.envios_bs)} Bs`, `* Delivery: ${bsTxt(m.gastos?.delivery_bs)} Bs`, '');
  l.push('📋 *Cuentas por cobrar (pendientes):*', ...lineasTamanos(pc.presentaciones));
  if (Number(pendiente.pedidos) > 0) l.push(`* Pendiente en total: ${usdTxt(pendiente.usd)} $ (${pendiente.pedidos} pedido${pendiente.pedidos === 1 ? '' : 's'})`);
  l.push('');
  l.push('✅ *Pagos de cuentas por cobrar:*', Number(pagosPC.cantidad) > 0 ? `* ${pagosPC.cantidad} pago${pagosPC.cantidad === 1 ? '' : 's'}: ${usdTxt(pagosPC.usd)} $` : '* 0', '');
  l.push('🎁 *Regalías:*', ...(regalias.length ? regalias : ['* 0']), '');
  l.push('💰 *Disponible en caja y bancos:*', '* Caja ($): ', '* Cuenta (Bs): ', '* Efectivo (Bs): ', '');
  l.push('📊 *TOTALES DEL DÍA:*',
    `* *Total unidades vendidas:* ${unidades}`,
    `* *Total adicionales:* ${bsTxt(totalAdicionalesBs)} Bs`,
    `* *Total cobrado en Bs:* ${bsTxt(c.total_bs)} Bs`,
    `* *Total general en ($):* ${usdTxt(totalUsd)} $`,
    `* *Total gastos:* ${bsTxt(totalGastos)} Bs`,
    `* *Total cuentas por cobrar:* ${usdTxt(pc.valor_usd || 0)} $`);
  return l.join('\n');
}

/** Copia texto; si el navegador no deja (página sin https), usa el método viejo. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch { /* sigue con el método viejo */ }
  const area = document.createElement('textarea');
  area.value = texto;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  document.body.removeChild(area);
  return ok;
}
