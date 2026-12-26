// Menú "Descargar" (solo Admin): el mes en Excel (todo, para el contador) o en PDF (resumen para imprimir).
// Sale de los mismos datos que muestra la pantalla. ExcelJS se carga solo al tocar "Excel".
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  GastoContable, ResumenContable, bs, diaCorto, enSuMoneda, mensajeError, nombreCuenta, nombreMes, nombreMesSolo,
  porcentaje, usd, usd2,
} from './formato';
import { etiquetaSemana } from './Sueldos';

const icoDescargar = <svg className="ico" viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>;
const MONEDA: Record<string, string> = { USD: '$', BS: 'Bs', USDT: 'USDT' };

function nombreArchivo(r: ResumenContable, ext: string) {
  const [y] = r.mes.split('-');
  return `Mirra-contabilidad-${nombreMesSolo(r.mes)}-${y}.${ext}`;
}
/** ¿Hay préstamo? (total cargado, cuota, abonos o una cuota en la lista mensual) */
function hayPrestamo(r: ResumenContable): boolean {
  const p = r.indicadores?.prestamo;
  return !!(p && (p.total > 0 || p.cuota > 0 || p.abonado > 0)) || (r.cifras?.prestamo_pagado || 0) > 0
    || (r.mensuales || []).some((g) => g.categoria === 'prestamo');
}
const fechaTxt = (f: string | null | undefined) => (f ? f.split('-').reverse().join('/') : '');
/** Fecha de verdad para Excel (se puede ordenar y filtrar) */
const fechaXls = (f: string | null | undefined) => {
  if (!f) return null;
  const [y, m, d] = f.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------
/** Arma el libro de Excel del mes (sin descargarlo). */
export async function armarExcel(r: ResumenContable) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mirra Perfumería';
  wb.created = new Date();
  const c = r.cifras;
  const ind = r.indicadores;
  const prestamo = hayPrestamo(r);
  const cuenta = (id: string | null | undefined) => (id ? nombreCuenta(r.cuentas, id) : '');
  const DOLAR = '"$"#,##0.00';
  const NUM = '#,##0.00';
  const FECHA = 'dd/mm/yyyy';

  type Col = { header: string; key: string; width: number; fmt?: string };
  const hoja = (nombre: string, cols: Col[], filas: Record<string, unknown>[], totalDe?: string) => {
    const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((x) => ({ header: x.header, key: x.key, width: x.width, style: x.fmt ? { numFmt: x.fmt } : {} }));
    filas.forEach((f) => ws.addRow(f));
    if (totalDe && filas.length) {
      const fila = ws.addRow({ [cols[0].key]: 'Total', [totalDe]: filas.reduce((s, f) => s + Number(f[totalDe] || 0), 0) });
      fila.font = { bold: true };
    }
    const cab = ws.getRow(1);
    cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B2420' } };
    if (filas.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    // Enlace de la foto de la factura
    const colFoto = cols.findIndex((x) => x.key === 'foto') + 1;
    if (colFoto > 0) {
      ws.eachRow((row, n) => {
        if (n === 1) return;
        const celda = row.getCell(colFoto);
        const url = typeof celda.value === 'string' ? celda.value : '';
        if (url.startsWith('http')) celda.value = { text: 'Ver foto', hyperlink: url };
      });
    }
    return ws;
  };

  // --- Resumen ---
  const res = wb.addWorksheet('Resumen');
  res.columns = [{ width: 46 }, { width: 18 }, { width: 60 }];
  const titulo = res.addRow([`Mirra Perfumería · Contabilidad de ${nombreMes(r.mes)}`]);
  titulo.font = { bold: true, size: 14 };
  res.addRow([`${r.cerrado ? 'Mes cerrado' : 'Mes abierto (las cifras pueden cambiar)'} · descargado el ${fechaTxt(r.hoy)} · tasa BCV ${r.tasa}`]);
  res.addRow([]);
  const linea = (txt: string, valor: number | null | undefined, nota = '', negrita = false) => {
    const f = res.addRow([txt, valor == null ? null : Number(valor), nota]);
    f.getCell(2).numFmt = DOLAR;
    if (negrita) f.font = { bold: true };
  };
  if (c) {
    linea('Ventas cobradas', c.ventas, `${c.pedidos} pedidos · ${c.frascos} frascos (sin regalías ni delivery)`, true);
    linea('+ Recargos cobrados', c.recargos_otros || 0, 'Bolsas de regalo y otros recargos de los pedidos (sin delivery)');
    linea('+ Otros ingresos', c.ingresos_extra, 'No son ventas');
    linea('− Gastos del mes', c.gastos_mes, '', true);
    linea('     Gastos mensuales', c.gastos_detalle.mensuales);
    linea('     Sueldos', c.gastos_detalle.sueldos);
    linea('     Día a día de la tienda', c.gastos_detalle.dia_a_dia);
    linea('     Mercancía', c.gastos_detalle.mercancia);
    linea('     Comisiones pagadas a influencers', c.gastos_detalle.comisiones || 0, 'De Marketing → Cupones');
    if (c.gastos_detalle.banco) linea('     Comisión de Bancamiga', c.gastos_detalle.banco, `${String(r.comision_banco?.pct ?? '').replace('.', ',')}% de los pagos móviles`);
    linea('     Otros gastos', c.gastos_detalle.otros, 'Reparaciones y otros');
    linea('= Te quedó', c.te_quedo, 'Lo que entró − lo que salió', true);
    if (prestamo) {
      linea('− Cuota del préstamo pagada', c.prestamo_pagado);
      linea('= Te quedó después del préstamo', c.te_quedo_con_prestamo, '', true);
    }
    res.addRow([]);
    linea('Pendiente por pagar (mensuales y sueldos)', c.pendiente_por_pagar);
    res.addRow(['Solo datos (no restan)']).font = { bold: true };
    linea('Salió en delivery a clientes', c.delivery_pagado || 0, 'Lo pagan los clientes en su pedido');
    linea('Delivery cobrado a clientes', c.delivery_cobrado || 0, 'Recargos de delivery de los pedidos');
    linea('Costo de lo vendido', c.costo_vendido, c.frascos_sin_costo ? `${c.frascos_sin_costo} frascos sin costo en la fórmula` : 'De las fórmulas');
    linea('Ganancia por frasco (ventas − costo)', c.ganancia_bruta, `Margen ${porcentaje(c.margen_bruto)}`);
    linea('Regalías (costo)', c.regalias_costo);
    linea('Comisiones ganadas por influencers', c.comisiones_ganadas, 'Restan cuando se pagan');
  }
  if (ind) {
    res.addRow([]);
    res.addRow(['Indicadores']).font = { bold: true };
    linea('Gastos previstos del mes', ind.gastos_previstos);
    linea('Punto de equilibrio (ventas mínimas)', ind.punto_equilibrio, ind.punto_equilibrio_frascos ? `${ind.punto_equilibrio_frascos} frascos` : 'Sin ventas con costo');
    res.addRow(['Margen de seguridad', ind.margen_seguridad == null ? '' : ind.margen_seguridad < 0 ? 'Sin margen' : `${Math.round(ind.margen_seguridad)}%`]);
    if (ind.prestamo.total > 0) {
      linea(`${ind.prestamo.nombre || 'Préstamo'}: total`, ind.prestamo.total);
      linea('Abonado', ind.prestamo.abonado);
      linea('Saldo por pagar', ind.prestamo.saldo);
      linea('Cuota prevista', ind.prestamo.cuota);
    }
  }

  // --- Ventas por día ---
  hoja('Ventas por día', [
    { header: 'Fecha', key: 'fecha', width: 14, fmt: FECHA }, { header: 'Ventas $', key: 'ventas', width: 14, fmt: DOLAR },
  ], (r.ventas_por_dia || []).map((v) => ({ fecha: fechaXls(v.dia), ventas: v.ventas })), 'ventas');

  // --- Gastos (mensuales, día a día, compras, otros) ---
  const colsGasto = (extra: Col[]): Col[] => [
    { header: 'Fecha', key: 'fecha', width: 12, fmt: FECHA }, ...extra,
    { header: 'Monto', key: 'monto', width: 14, fmt: NUM }, { header: 'Moneda', key: 'moneda', width: 8 },
    { header: 'Tasa BCV', key: 'tasa', width: 11, fmt: '#,##0.0000' }, { header: 'Compra USDT (Bs)', key: 'compra', width: 17, fmt: '#,##0.00' },
    { header: 'En $', key: 'usd', width: 12, fmt: DOLAR },
    { header: 'Salió de', key: 'cuenta', width: 14 }, { header: 'Registró', key: 'quien', width: 14 },
    { header: 'Nota', key: 'nota', width: 30 }, { header: 'Factura', key: 'foto', width: 10 },
  ];
  const filaGasto = (g: GastoContable, extra: Record<string, unknown>) => ({
    fecha: fechaXls(g.fecha), ...extra, monto: g.monto, moneda: MONEDA[g.moneda] || g.moneda,
    tasa: g.moneda === 'USD' ? null : g.tasa, compra: g.tasa_compra ?? null, usd: g.monto_usd, cuenta: cuenta(g.cuenta),
    quien: g.creado_por_nombre || '', nota: g.nota || '', foto: g.foto_url || '',
  });

  const mensuales = r.mensuales || [];
  hoja('Gastos mensuales', colsGasto([
    { header: 'Gasto', key: 'des', width: 26 }, { header: 'Tipo', key: 'grupo', width: 18 }, { header: 'Estado', key: 'estado', width: 11 },
  ]), mensuales.map((g) => ({
    ...filaGasto(g, { des: g.descripcion, grupo: g.categoria === 'prestamo' ? 'Préstamo' : g.grupo || 'Otros', estado: g.estado === 'pagado' ? 'Pagado' : 'Pendiente' }),
    ...(g.estado === 'pagado' ? {} : { monto: null, usd: null, tasa: null, compra: null, cuenta: '' }),
  })), 'usd');

  const filasS = r.sueldos?.filas || [];
  hoja('Sueldos', [
    { header: 'Semana trabajada', key: 'semana', width: 18 }, { header: 'Empleado', key: 'emp', width: 18 },
    { header: 'Estado', key: 'estado', width: 11 }, { header: 'Día de pago', key: 'fecha', width: 12, fmt: FECHA },
    { header: 'En $', key: 'usd', width: 12, fmt: DOLAR }, { header: 'Bs', key: 'bs', width: 14, fmt: NUM },
    { header: 'USDT', key: 'usdt', width: 11, fmt: NUM }, { header: 'Compra USDT (Bs)', key: 'compra', width: 17, fmt: '#,##0.00' },
    { header: 'Tasa BCV', key: 'tasa', width: 11, fmt: '#,##0.0000' }, { header: 'Salió de', key: 'cuenta', width: 14 },
    { header: 'Nota', key: 'nota', width: 30 }, { header: 'Recibo', key: 'foto', width: 10 },
  ], filasS.map((f) => {
    const pagado = f.estado === 'pagado';
    return {
      semana: etiquetaSemana(f.semana_inicio), emp: f.empleado, estado: pagado ? 'Pagado' : 'Pendiente',
      fecha: pagado ? fechaXls(f.fecha_pago) : null, usd: pagado ? f.monto_usd : null, bs: pagado ? f.monto_bs ?? null : null,
      usdt: pagado ? f.monto_usdt ?? null : null, compra: pagado ? f.tasa_compra ?? null : null,
      tasa: pagado ? f.tasa ?? null : null, cuenta: pagado ? cuenta(f.cuenta) : '', nota: f.nota || '', foto: f.foto_url || '',
    };
  }), 'usd');

  const catNombre = (id: string | null) => r.categorias_dia.find((x) => x.id === id)?.nombre || 'Otros';
  hoja('Día a día', colsGasto([
    { header: 'Tipo', key: 'cat', width: 16 }, { header: 'Descripción', key: 'des', width: 28 }, { header: 'Guía', key: 'guia', width: 16 },
  ]), r.dia.filter((g) => g.categoria !== 'delivery').map((g) => filaGasto(g, { cat: catNombre(g.categoria), des: g.descripcion || '', guia: g.guia || '' })), 'usd');

  // Aparte: no resta (lo paga el cliente)
  hoja('Delivery a clientes', colsGasto([{ header: 'Descripción', key: 'des', width: 30 }]),
    r.dia.filter((g) => g.categoria === 'delivery').map((g) => filaGasto(g, { des: g.descripcion || '' })), 'usd');

  hoja('Recargos de pedidos', [
    { header: 'Fecha', key: 'fecha', width: 12, fmt: FECHA }, { header: 'Pedido', key: 'ped', width: 10 },
    { header: 'Cliente', key: 'cli', width: 26 }, { header: 'Motivo', key: 'mot', width: 28 },
    { header: 'Suma $', key: 'usd', width: 12, fmt: DOLAR }, { header: 'Delivery $ (no suma)', key: 'del', width: 20, fmt: DOLAR },
  ], (r.recargos || []).map((x) => ({
    fecha: fechaXls(x.fecha), ped: x.pedido_id, cli: x.cliente || '', mot: x.motivo, usd: x.delivery ? null : x.monto, del: x.delivery ? x.monto : null,
  })), 'usd');

  hoja('Compras y otros', colsGasto([
    { header: 'Tipo', key: 'tipo', width: 22 }, { header: 'Descripción', key: 'des', width: 30 },
  ]), [
    ...r.compras.map((g) => filaGasto(g, { tipo: 'Mercancía', des: g.descripcion || '' })),
    ...(r.otros || []).map((g) => filaGasto(g, { tipo: 'Otro gasto', des: g.descripcion || '' })),
  ], 'usd');

  hoja('Otros ingresos', [
    { header: 'Fecha', key: 'fecha', width: 12, fmt: FECHA }, { header: 'Concepto', key: 'con', width: 26 },
    { header: 'Monto', key: 'monto', width: 14, fmt: NUM }, { header: 'Moneda', key: 'moneda', width: 8 },
    { header: 'En $', key: 'usd', width: 12, fmt: DOLAR }, { header: 'Entró a', key: 'cuenta', width: 14 },
    { header: 'Registró', key: 'quien', width: 14 }, { header: 'Nota', key: 'nota', width: 30 },
  ], (r.ingresos || []).map((i) => ({
    fecha: fechaXls(i.fecha), con: i.concepto, monto: i.monto, moneda: MONEDA[i.moneda] || i.moneda, usd: i.monto_usd,
    cuenta: cuenta(i.cuenta), quien: i.creado_por_nombre || '', nota: i.nota || '',
  })), 'usd');

  return wb;
}

async function descargarExcel(r: ResumenContable) {
  const wb = await armarExcel(r);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombreArchivo(r, 'xlsx');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

// ---------------------------------------------------------------------------
// PDF: una página limpia que se abre con la ventana de imprimir ("Guardar como PDF")
// ---------------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x] as string));

/** " a Bs 1.100" si los USDT se compraron */
const compraTxt = (g: GastoContable) => (g.tasa_compra ? ` a ${bs(g.tasa_compra)}` : '');

export function htmlResumen(r: ResumenContable): string {
  const c = r.cifras;
  const ind = r.indicadores;
  const prestamo = hayPrestamo(r);
  const mes = nombreMes(r.mes);
  const fila = (a: string, b: string, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="n">${b}</td></tr>`;
  const pasos = c ? [
    fila('Ventas cobradas', usd2(c.ventas), 'f'),
    fila(`<small>${c.pedidos} pedidos · ${c.frascos} frascos · sin regalías ni delivery</small>`, ''),
    ...((c.recargos_otros || 0) > 0 ? [fila('+ Recargos cobrados <small>(bolsas de regalo y otros, sin delivery)</small>', usd2(c.recargos_otros))] : []),
    ...(c.ingresos_extra > 0 ? [fila('+ Otros ingresos <small>(no son ventas)</small>', usd2(c.ingresos_extra))] : []),
    fila('− Gastos del mes', usd2(c.gastos_mes)),
    fila(`<small>Mensuales ${usd2(c.gastos_detalle.mensuales)} · sueldos ${usd2(c.gastos_detalle.sueldos)} · día a día ${usd2(c.gastos_detalle.dia_a_dia)} · mercancía ${usd2(c.gastos_detalle.mercancia)} · comisiones pagadas ${usd2(c.gastos_detalle.comisiones || 0)}${c.gastos_detalle.banco ? ` · comisión de Bancamiga ${usd2(c.gastos_detalle.banco)}` : ''} · otros ${usd2(c.gastos_detalle.otros)}</small>`, ''),
    fila('= Te quedó', usd2(c.te_quedo), 'tot'),
    ...(prestamo ? [
      fila('− Cuota del préstamo pagada', usd2(c.prestamo_pagado)),
      fila('= Te quedó después del préstamo', usd2(c.te_quedo_con_prestamo), 'f'),
    ] : []),
  ].join('') : '';
  const extra = c ? [
    fila('Pendiente por pagar (mensuales y sueldos)', usd2(c.pendiente_por_pagar)),
    ...((c.delivery_pagado || 0) > 0 || (c.delivery_cobrado || 0) > 0 ? [fila(`Salió en delivery a clientes <small>(no resta; cobrado a clientes ${usd2(c.delivery_cobrado)})</small>`, usd2(c.delivery_pagado))] : []),
    fila(`Costo de lo vendido <small>(solo dato; margen ${porcentaje(c.margen_bruto)})</small>`, usd2(c.costo_vendido)),
    fila('Regalías <small>(costo, solo dato)</small>', usd2(c.regalias_costo)),
    fila('Comisiones ganadas por influencers <small>(restan cuando se pagan)</small>', usd2(c.comisiones_ganadas)),
  ].join('') : '';
  const indic = ind ? [
    fila('Punto de equilibrio', ind.punto_equilibrio == null ? '—' : `${usd(ind.punto_equilibrio)}${ind.punto_equilibrio_frascos ? ` · ${ind.punto_equilibrio_frascos} frascos` : ''}`, 'w'),
    fila('Margen de seguridad', ind.margen_seguridad == null ? '—' : ind.margen_seguridad < 0 ? 'Sin margen' : porcentaje(ind.margen_seguridad)),
    fila('Gastos previstos del mes', usd(ind.gastos_previstos)),
    ...(ind.prestamo.total > 0 ? [fila(esc(ind.prestamo.nombre || 'Préstamo'), `${usd(ind.prestamo.saldo)} por pagar de ${usd(ind.prestamo.total)}`, 'w')] : []),
  ].join('') : '';

  const mensuales = (r.mensuales || []).map((g) => {
    const tipo = g.categoria === 'prestamo' ? 'Préstamo' : g.grupo || 'Otros';
    return `<tr><td>${esc(g.descripcion)}${tipo !== g.descripcion ? `<small>${esc(tipo)}</small>` : ''}</td>
    <td>${g.estado === 'pagado' ? `Pagado ${esc(diaCorto(g.fecha))}` : '<b class="p">Pendiente</b>'}</td>
    <td class="cta">${g.estado === 'pagado' ? esc(nombreCuenta(r.cuentas, g.cuenta)) : ''}</td>
    <td class="n">${g.estado === 'pagado' ? `${usd2(g.monto_usd)}${g.moneda !== 'USD' ? `<small>${esc(enSuMoneda(g.monto, g.moneda) + compraTxt(g))}</small>` : ''}` : `<span class="g">${usd2(g.monto_usd)}</span>`}</td></tr>`;
  }).join('');

  const filasS = r.sueldos?.filas || [];
  const sPag = filasS.filter((f) => f.estado === 'pagado');
  const sueldos = filasS.length ? `<tr><td>Sueldos semanales<small>${r.sueldos?.semanas.length || 0} semanas · ${sPag.length} de ${filasS.length} pagos</small></td>
    <td>${sPag.length === filasS.length ? 'Pagado' : '<b class="p">Faltan pagos</b>'}</td><td class="cta"></td>
    <td class="n">${usd2(sPag.reduce((s, f) => s + f.monto_usd, 0))}${sPag.some((f) => f.monto_bs) ? `<small>${bs(sPag.reduce((s, f) => s + (f.monto_bs || 0), 0))}</small>` : ''}${sPag.length < filasS.length ? `<small>de ${usd2(filasS.reduce((s, f) => s + f.monto_usd, 0))} previstos</small>` : ''}</td></tr>` : '';

  const dia = r.categorias_dia.filter((cat) => !cat.no_resta).map((cat) => {
    const l = r.dia.filter((g) => g.categoria === cat.id);
    return l.length ? fila(`${esc(cat.nombre)} <small>(${l.length})</small>`, usd2(l.reduce((s, g) => s + g.monto_usd, 0))) : '';
  }).join('');
  const otros = [...r.compras.map((g) => ['Mercancía', g] as const), ...(r.otros || []).map((g) => ['Otro gasto', g] as const)]
    .map(([t, g]) => `<tr><td>${esc(g.descripcion || t)}<small>${t} · ${esc(diaCorto(g.fecha))}${g.moneda === 'USDT' ? ` · ${esc(enSuMoneda(g.monto, g.moneda) + compraTxt(g))}` : ''}</small></td><td class="n">${usd2(g.monto_usd)}</td></tr>`).join('');

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(nombreArchivo(r, 'pdf').replace(/\.pdf$/, ''))}</title>
<style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{margin:0 auto;max-width:760px;padding:18px;font:12.5px/1.45 Montserrat,"Segoe UI",Arial,sans-serif;color:#2b2420;background:#fff}
h1{font:400 26px Georgia,"Times New Roman",serif;margin:0}
h2{font:400 17px Georgia,"Times New Roman",serif;margin:18px 0 6px;padding-bottom:4px;border-bottom:1px solid #e6dccb}
.ceja{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#a07a3c;font-weight:600}
.sub{color:#7a6e63;margin:2px 0 0}
table{width:100%;border-collapse:collapse}
td{padding:5px 4px;border-bottom:1px solid #f0e9dd;vertical-align:top}
td.n{text-align:right;white-space:nowrap;font-weight:600}
small{display:block;color:#7a6e63;font-size:10.5px;font-weight:400}
td small{display:block}
tr.f td{font-weight:700}
tr.tot td{background:#2b2420;color:#fff;font-weight:700;font-size:14px;padding:8px}
.p{color:#a86a12}.g{color:#9a9087;font-weight:400}
.dos{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.pie{margin-top:18px;font-size:10.5px;color:#9a9087;text-align:center}
.no{margin:0 0 14px;display:flex;gap:8px}
.no button{font:600 13px Montserrat,Arial,sans-serif;padding:9px 16px;border-radius:10px;border:1px solid #cfc4b4;background:#fff;cursor:pointer}
.no button.b{background:#2b2420;color:#fff;border-color:#2b2420}
section.junta{break-inside:avoid}
h2{break-after:avoid}
tr{break-inside:avoid}
@media (max-width:600px){.dos{grid-template-columns:1fr;gap:0}body{padding:12px}tr.w td.n{white-space:normal}td.cta{display:none}}
@media print{.no{display:none}body{padding:0}}
</style></head><body>
<div class="no"><button class="b" onclick="print()">Guardar como PDF o imprimir</button><button onclick="close()">Cerrar</button></div>
<span class="ceja">Mirra Perfumería · Contabilidad</span>
<h1>${esc(mes)}</h1>
<p class="sub">${r.cerrado ? 'Mes cerrado' : 'Mes abierto: las cifras pueden cambiar'} · sacado el ${esc(fechaTxt(r.hoy))} · todo en $ (Bs a tasa BCV; USDT según a cuánto se compraron)</p>
<section class="junta"><h2>¿Cómo se llegó a lo que te quedó?</h2><table>${pasos}</table></section>
<div class="dos">
<section class="junta"><h2>Indicadores</h2><table>${indic}</table></section>
<section class="junta"><h2>Aparte</h2><table>${extra}</table></section>
</div>
<section><h2>Gastos mensuales</h2><table>${mensuales}${sueldos}</table></section>
<div class="dos">
<section><h2>Día a día de la tienda</h2><table>${dia || fila('<span class="g">Sin gastos</span>', '')}</table></section>
<section><h2>Compras y otros gastos</h2><table>${otros || fila('<span class="g">Sin gastos</span>', '')}</table></section>
</div>
<p class="pie">El detalle completo de cada gasto está en el Excel del mes.</p>
<script>window.addEventListener('load',function(){setTimeout(function(){print()},300)})</script>
</body></html>`;
}

function abrirPdf(r: ResumenContable) {
  const w = window.open('', '_blank');
  if (!w) throw new Error('El navegador bloqueó la ventana. Permite ventanas emergentes e inténtalo otra vez.');
  w.document.open();
  w.document.write(htmlResumen(r));
  w.document.close();
}

// ---------------------------------------------------------------------------
export default function Descargar({ r }: { r: ResumenContable }) {
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ver) return undefined;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setVer(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [ver]);

  const excel = async () => {
    setVer(false); setOcupado(true);
    try { await descargarExcel(r); toast.success('Excel descargado'); } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  const pdf = () => {
    setVer(false);
    try { abrirPdf(r); } catch (e) { toast.error(mensajeError(e)); }
  };

  return (
    <div ref={caja} className={`menuDesc${ver ? ' ver' : ''}`}>
      <button type="button" className="btn sec" disabled={ocupado} aria-expanded={ver} onClick={() => setVer((v) => !v)}>
        {icoDescargar}{ocupado ? 'Preparando…' : 'Descargar'}</button>
      <div className="op">
        <button type="button" onClick={excel}>Excel (.xlsx)<small>Todo el mes, para el contador</small></button>
        <button type="button" onClick={pdf}>PDF<small>Resumen del mes para imprimir</small></button>
      </div>
    </div>
  );
}
