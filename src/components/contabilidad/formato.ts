// Formatos y tipos de la pantalla Contabilidad (cifras en $ al estilo venezolano: $7.962 · $13,50).

export type Moneda = 'USD' | 'BS' | 'USDT';
export interface Cuenta { id: string; nombre: string; moneda: Moneda }

export interface GastoContable {
  id: number;
  mes: string;
  fecha: string | null;
  clase: 'mensual' | 'dia' | 'compra' | 'otro';
  categoria: string | null;
  mensual_id: number | null;
  descripcion: string | null;
  estado: 'pagado' | 'pendiente';
  monto: number;
  moneda: Moneda;
  /** Tasa BCV usada (Bs, y USDT comprados) */
  tasa: number | null;
  /** Solo USDT: a cuántos Bs se compró cada uno (null = no se compraron: 1 USDT = $1) */
  tasa_compra?: number | null;
  monto_usd: number;
  cuenta: string | null;
  guia: string | null;
  foto_key: string | null;
  foto_url?: string | null;
  nota: string | null;
  creado_por: number | null;
  creado_por_nombre: string | null;
  creado_dia: string;
  grupo?: string | null;
  dia_pago?: number | null;
  previsto?: number | null;
  previsto_moneda?: Moneda | null;
  mes_pasado_usd?: number | null;
  /** Solo en los borrados */
  borrado_por_nombre?: string | null;
  borrado_cuando?: string | null;
}

export interface FilaSueldo {
  id: number | null;
  empleado_id: number;
  empleado: string;
  semana_inicio: string;
  semana_fin: string;
  estado: 'pagado' | 'pendiente';
  mes: string;
  monto_usd: number;
  tasa?: number | null;
  monto_bs?: number | null;
  monto_usdt?: number | null;
  tasa_compra?: number | null;
  cuenta?: string | null;
  fecha_pago?: string | null;
  foto_key?: string | null;
  foto_url?: string | null;
  nota?: string | null;
}

export interface Empleado { id: number; nombre: string; sueldo_semanal: number; cuenta: string | null; activo: boolean; desde: string | null }

export interface ResumenContable {
  vista: 'admin' | 'tienda';
  mes: string;
  tasa: number;
  /** Última tasa a la que se compraron USDT (Bs por USDT) */
  tasa_usdt?: number | null;
  hoy: string;
  cerrado: boolean;
  cuentas: Cuenta[];
  categorias_dia: { id: string; nombre: string; no_resta?: boolean }[];
  usuario_id?: number;
  cifras?: {
    ventas: number; pedidos: number; frascos: number; costo_vendido: number; frascos_sin_costo: number;
    ganancia_bruta: number; margen_bruto: number; gastos_mes: number;
    gastos_detalle: { mensuales: number; sueldos: number; dia_a_dia: number; otros: number; mercancia: number; comisiones?: number; banco?: number };
    regalias_costo: number; comisiones_ganadas: number;
    te_quedo: number; prestamo_pagado: number; te_quedo_con_prestamo: number; pendiente_por_pagar: number;
    compras_mercancia: number; ingresos_extra: number;
    recargos_otros?: number; delivery_cobrado?: number; delivery_pagado?: number;
    vs_anterior: { ventas: number | null; te_quedo: number | null } | null;
  };
  indicadores?: {
    gastos_previstos: number; punto_equilibrio: number | null; punto_equilibrio_frascos: number | null;
    superado_el: string | null; margen_seguridad: number | null;
    prestamo: { nombre: string; total: number; cuota: number; abonado: number; saldo: number };
  };
  ventas_por_dia?: { dia: string; ventas: number }[];
  sin_costo?: { producto: string; presentacion: string; unidades: number }[];
  regalias?: { pedidos: number; unidades: number; costo: number };
  comisiones?: { pedidos: number; monto: number };
  /** Lo que Bancamiga descuenta de los pagos móviles (resta solo) */
  comision_banco?: { total: number; bs: number; recibido_bs: number; pagos: number; sin_tasa: number; pct: number; repetidas: { id: number; descripcion: string | null; monto_usd: number }[] };
  comisiones_pagadas?: {
    total: number;
    pagos: { id: number; colaborador: string | null; monto: number; referencia: string | null; fecha: string; desde: string | null; hasta: string | null }[];
    repetidas_en_otros: { id: number; descripcion: string | null; monto_usd: number }[];
  };
  /** Recargos de los pedidos del mes; los de delivery no suman a "Te quedó" */
  recargos?: { id: number; pedido_id: number; fecha: string; cliente: string | null; motivo: string; monto: number; delivery: boolean }[];
  mensuales?: GastoContable[];
  sueldos?: { semanas: { inicio: string; fin: string }[]; empleados: Empleado[]; filas: FilaSueldo[] };
  dia: GastoContable[];
  compras: GastoContable[];
  otros?: GastoContable[];
  borrados?: GastoContable[];
  ingresos?: { id: number; fecha: string; concepto: string; monto: number; moneda: Moneda; monto_usd: number; cuenta: string | null; nota: string | null; creado_por_nombre: string | null }[];
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const entero = (n: number) => Math.round(n).toLocaleString('es-VE');
/** $7.962 (sin céntimos si es entero o grande) */
export function usd(n: number | null | undefined): string {
  const v = Number(n || 0);
  const neg = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1000 || Number.isInteger(a)) return `${neg}$${entero(a)}`;
  return `${neg}$${a.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
/** $13,50 (siempre con céntimos si los tiene) */
export function usd2(n: number | null | undefined): string {
  const v = Number(n || 0);
  const neg = v < 0 ? '−' : '';
  const a = Math.abs(v);
  return `${neg}$${a.toLocaleString('es-VE', { minimumFractionDigits: Number.isInteger(a) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export function bs(n: number | null | undefined): string {
  return `Bs ${Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function enSuMoneda(monto: number, moneda: Moneda): string {
  if (moneda === 'BS') return bs(monto);
  if (moneda === 'USDT') return `${Number(monto || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 })} USDT`;
  return usd2(monto);
}
export function numeroTexto(n: number | null | undefined, dec = 2): string {
  if (n == null || Number.isNaN(Number(n))) return '';
  return Number(n).toLocaleString('es-VE', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}
/** "1.234,5" o "1234.5" → 1234.5; "5.000" (punto de miles, como lo escribe numeroTexto) → 5000 */
export function leerNumero(txt: string): number {
  const t = String(txt || '').trim().replace(/\s/g, '');
  if (!t) return NaN;
  const normal = t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  return Number(normal);
}
export function porcentaje(n: number | null | undefined): string {
  return `${Math.round(Number(n || 0))}%`;
}

export function nombreMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return `${MESES[m - 1].charAt(0).toUpperCase()}${MESES[m - 1].slice(1)} ${y}`;
}
export function nombreMesSolo(mes: string): string {
  return MESES[Number(mes.split('-')[1]) - 1];
}
export function mesAnterior(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
export function mesSiguiente(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
/** "5 nov" */
export function diaCorto(fecha: string | null | undefined): string {
  if (!fecha) return '';
  const [, m, d] = fecha.split('-').map(Number);
  return `${d} ${MESES_CORTOS[m - 1]}`;
}
/** "19 de noviembre" */
export function diaLargo(fecha: string | null | undefined): string {
  if (!fecha) return '';
  const [, m, d] = fecha.split('-').map(Number);
  return `${d} de ${MESES[m - 1]}`;
}
/** Hoy en Venezuela, AAAA-MM-DD */
export function hoyCaracas(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
}
export function ultimoDia(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
/** Fecha por defecto para un pago del mes: hoy si es este mes; si no, el último día del mes. */
export function fechaParaMes(mes: string, hoy: string): string {
  if (hoy.slice(0, 7) === mes) return hoy;
  return hoy.slice(0, 7) > mes ? ultimoDia(mes) : `${mes}-01`;
}

/** Mensaje legible del error que devuelve apiFetch (trae el JSON del servidor como texto). */
export function mensajeError(e: unknown): string {
  const txt = e instanceof Error ? e.message : String(e || '');
  try {
    const j = JSON.parse(txt);
    if (j && (j.error || j.message)) return String(j.error || j.message);
  } catch { /* no era JSON */ }
  return txt || 'Algo salió mal';
}

export function nombreCuenta(cuentas: Cuenta[], id: string | null | undefined): string {
  if (!id) return '—';
  return cuentas.find((c) => c.id === id)?.nombre || id;
}

export function iniciales(nombre: string | null | undefined): string {
  return String(nombre || '?').trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('') || '?';
}

/** Semanas del mes para filtrar (lunes a domingo, cortadas al mes; un pedacito de 1-2 días se une al vecino). */
export function semanasParaFiltro(mes: string): { etiqueta: string; desde: string; hasta: string }[] {
  const fin = ultimoDia(mes);
  const corto = MESES_CORTOS[Number(mes.split('-')[1]) - 1];
  const tramos: [number, number][] = [];
  let d = 1;
  const ultimo = Number(fin.slice(8));
  while (d <= ultimo) {
    const dow = (new Date(`${mes}-${String(d).padStart(2, '0')}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
    const hasta = Math.min(ultimo, d + (6 - dow));
    tramos.push([d, hasta]);
    d = hasta + 1;
  }
  if (tramos.length > 1 && tramos[0][1] - tramos[0][0] < 2) { tramos[1][0] = tramos[0][0]; tramos.shift(); }
  const n = tramos.length;
  if (n > 1 && tramos[n - 1][1] - tramos[n - 1][0] < 2) { tramos[n - 2][1] = tramos[n - 1][1]; tramos.pop(); }
  return tramos.map(([a, b]) => ({
    etiqueta: `${a}-${b} ${corto}`,
    desde: `${mes}-${String(a).padStart(2, '0')}`,
    hasta: `${mes}-${String(b).padStart(2, '0')}`,
  }));
}

/** Monto en su moneda con su equivalencia en $ debajo. */
export function montoConEquivalencia(g: { monto: number; moneda: Moneda; monto_usd: number; tasa?: number | null; tasa_compra?: number | null }): { arriba: string; abajo: string | null } {
  if (g.moneda === 'BS') return { arriba: bs(g.monto), abajo: `≈ ${usd2(g.monto_usd)}${g.tasa ? ` · BCV ${numeroTexto(g.tasa, 4)}` : ''}` };
  if (g.moneda === 'USDT') return { arriba: `${numeroTexto(g.monto)} USDT`, abajo: g.tasa_compra
    ? `= ${usd2(g.monto_usd)} · comprado a Bs ${numeroTexto(g.tasa_compra)}` : `= ${usd2(g.monto_usd)} · 1 USDT = $1` };
  return { arriba: usd2(g.monto), abajo: null };
}
