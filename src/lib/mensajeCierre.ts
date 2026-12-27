// Mensaje corto del cierre para el grupo de WhatsApp (2026-12-27). Primero lo que quedó; lo que está en cero no sale.
// Los números vienen del cierre (backend services/cierreDia.js, close.dia). El detalle completo queda en el panel.
import { n, type CierreDia } from '@/components/cierre/tipos';

export type Disponible = { caja_usd: number | null; cuenta_bs: number | null; efectivo_bs: number | null };

const tasaTxt = (v: number) => Number(v || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const unidadesDe = (g: any) => (g?.presentaciones || []).reduce((s: number, p: any) => s + (Number(p.unidades) || 0), 0);

/** "3.000,00 Bs + 2,00 $" */
export function totalPorMoneda(lista: { monto: number; moneda: string }[]): string {
  const total = new Map<string, number>();
  for (const g of lista) total.set(g.moneda, (total.get(g.moneda) || 0) + g.monto);
  return [...total].map(([m, v]) => `${n(v)} ${m === 'BS' ? 'Bs' : m === 'USD' ? '$' : m}`).join(' + ');
}

export function armarMensajeCierre(close: any, fecha: string, disponible: Disponible, actualizado: boolean): string {
  const dia: CierreDia = close.dia;
  const [a, m, d] = fecha.split('-');
  const tasa = Number(close.mensaje?.tasa_dia) || 0;
  const ad = close.mensaje?.adicionales || {};
  const pendientes = dia.deliverys.pendientes;
  const tamanos = (close.presentaciones || []).filter((p: any) => Number(p.unidades) > 0)
    .map((p: any) => `${String(p.presentacion).replace(/ml$/, ' ml')}: ${p.unidades}`).join(' · ');

  const l: string[] = [`🧾 *${actualizado ? 'CIERRE ACTUALIZADO' : 'CIERRE'} ${d}/${m}/${a}*`];
  if (tasa) l.push(`Tasa: ${tasaTxt(tasa)} Bs`);
  l.push('', `*Quedó: ${n(dia.quedo)} $*`);
  const delivery = dia.delivery_pagado > 0 ? ` − delivery ${n(dia.delivery_pagado)} $` : pendientes ? ' − delivery sin anotar' : '';
  l.push(`Cobrado ${n(dia.cobrado)} $${delivery}`);
  if (dia.cashea_despues > 0) l.push(`Cashea deposita después: ${n(dia.cashea_despues)} $`);
  if (dia.otro_dia.completados_otro_dia.usd > 0) l.push(`Pagos de pedidos de otro día: ${n(dia.otro_dia.completados_otro_dia.usd)} $ (no incluido)`);

  const vendidos = unidadesDe(close);
  l.push('', `*${vendidos} perfume${vendidos === 1 ? '' : 's'} en ${close.cantidad_pedidos} pedido${close.cantidad_pedidos === 1 ? '' : 's'}*`);
  if (tamanos) l.push(tamanos);
  const extras = [['Bolsas', ad.bolsas?.uds], ['Llaveros', ad.llaveros?.uds], ['Otros adicionales', ad.otros?.uds],
    ['Regalías', unidadesDe(close.regalias)], ['Entregado por cobrar', unidadesDe(close.por_cobrar)]].filter(([, v]) => Number(v) > 0);
  if (extras.length) l.push(extras.map(([t, v]) => `${t}: ${v}`).join(' · '));

  if (dia.medios.length) l.push('', '*Pagos*', ...dia.medios.map((x) => `${x.tipo}: ${n(x.usd)} $`));

  const abajo: string[] = [];
  if (dia.gastos.lista.length) abajo.push(`Otros gastos: ${totalPorMoneda(dia.gastos.lista)}`);
  else if (!dia.gastos.listos) abajo.push('Otros gastos: sin anotar');
  const disp = [disponible.caja_usd != null && `${n(disponible.caja_usd)} $ en caja`, disponible.cuenta_bs != null && `${n(disponible.cuenta_bs)} Bs en cuenta`,
    disponible.efectivo_bs ? `${n(disponible.efectivo_bs)} Bs en efectivo` : ''].filter(Boolean);
  if (disp.length) abajo.push(`Disponible: ${disp.join(' · ')}`);
  if (abajo.length) l.push('', ...abajo);

  l.push('');
  if (!dia.faltan.length && !pendientes) l.push('✅ Todo está pagado y anotado');
  for (const f of dia.faltan) l.push(`⚠️ Al pedido #${f.pedido_id} le faltan ${n(f.usd)} $`);
  if (pendientes) l.push(`⚠️ Deliverys sin anotar: ${pendientes}`);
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
