// Datos de la pantalla Cierre diario (backend services/cierreDia.js → close.dia)
export type PagoDelCierre = { pedido_id: number; cliente: string | null; referencia: string | null; monto: number; moneda: string; usd: number; dia: string };
export type Medio = { tipo: string; moneda: string; monto: number; usd: number; pagos: PagoDelCierre[] };
export type Grupo = { usd: number; pagos: number; pedidos: number[] };
export type GastoDelivery = { id: number; descripcion: string | null; nota: string | null; monto: number; moneda: string; editable: boolean };
export type DeliveryPedido = {
  pedido_id: number; cliente: string | null; cobrado_usd: number;
  /** falta · anotado · sin_pago (no hubo que pagar) · junto (un solo gasto por varios pedidos) */
  estado: 'falta' | 'anotado' | 'sin_pago' | 'junto';
  gasto_id: number | null; monto: number | null; moneda: string; editable: boolean;
};
export type GastoDia = {
  id: number; categoria: string; descripcion: string | null; monto: number; moneda: string; monto_usd: number;
  tasa_compra: number | null; cuenta: string | null; foto_key: string | null; editable: boolean;
};
export type CierreDia = {
  perfumes: number; delivery_cobrado: number; otros_recargos: number; falta: number;
  faltan: { pedido_id: number; cliente: string | null; usd: number }[];
  cobrado: number; delivery_pagado: number; quedo: number; cashea_despues: number; recibido: number;
  medios: Medio[];
  otro_dia: Record<'antes' | 'despues' | 'sin_completar' | 'completados_otro_dia' | 'cancelados' | 'sin_pedido', Grupo>;
  deliverys: { lista: DeliveryPedido[]; pendientes: number; otros: GastoDelivery[]; sin_asignar: GastoDelivery[]; total_usd: number; total_bs: number; cantidad: number };
  gastos: { lista: GastoDia[]; listos: boolean; categorias: { id: string; nombre: string }[]; cuentas: { id: string; nombre: string; moneda: string }[]; tasa_usdt: number | null };
  huella: string;
  cierre: null | {
    version: number; hora: string; usuario: string | null;
    disponible: { caja_usd: number | null; cuenta_bs: number | null; efectivo_bs: number | null } | null;
    cambio: null | { antes: number; ahora: number; entraron: number[]; entraron_usd: number; salieron: number[]; salieron_usd: number };
  };
};

// 'always': punto de miles también en 2.400,00 (el español lo quita con 4 cifras)
const FORMATO = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;
export const n = (v: number) => Number(v || 0).toLocaleString('es-VE', FORMATO);
export const usd = (v: number) => `${n(v)}\u00a0$`;
export const enBs = (v: number) => `${n(v)}\u00a0Bs`;
export const conMoneda = (v: number, m: string) => `${n(v)}\u00a0${m === 'BS' ? 'Bs' : m === 'USD' ? '$' : m}`;
