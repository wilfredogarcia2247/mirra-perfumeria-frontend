/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { agruparPorSet, lineasConSets, NOMBRE_SET, type EtiquetaSet } from '@/lib/setsPedido';

// Cantidad y tamaño de cada perfume resaltados (pedido del dueño 2026-12-21): rojo y negrita en la ventana del pedido,
// negrita en "Copiar pedido". El tamaño se lee del nombre ("… Presentación 100ml").
const ML_EN_NOMBRE = /(\d+(?:[.,]\d+)?\s*ml)\b/i;
const ROJO_FUERTE = 'font-bold text-red-600';
function NombreConMl({ nombre }: { nombre: string }) {
  const partes = nombre.split(ML_EN_NOMBRE);
  if (partes.length < 3) return <>{nombre}</>;
  return <>{partes.map((t, i) => (i % 2 === 1 ? <span key={i} className={ROJO_FUERTE}>{t}</span> : t))}</>;
}
const nombreConMlNegrita = (nombre: string) => nombre.replace(ML_EN_NOMBRE, '*$1*');

// Marca "🎁 Set para ella / para él" en la lista y en la ventana del pedido (pedido del dueño 2026-12-21):
// para saber de un vistazo que el cliente compró el Set toda ocasión.
function MarcaSet({ productos, className = '' }: { productos: any; className?: string }) {
  if (!Array.isArray(productos) || productos.length === 0) return null;
  const { sets } = agruparPorSet(productos, (l: any) => l?.set_etiqueta);
  if (sets.length === 0) return null;
  return (
    <>
      {sets.map((s) => (
        <span key={s.etiqueta} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#b08a57]/60 bg-[#fbf5ea] px-1.5 py-[2px] text-[10.5px] font-semibold text-[#7a5c33] ${className}`}>
          🎁 {NOMBRE_SET[s.etiqueta]}
        </span>
      ))}
    </>
  );
}
import { Layout } from "@/components/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPedidosStats, getPedidosPaginated, getPedidoVenta, completarPedidoVenta, cancelarPedidoVenta, API_URL, getToken, createPago, updatePedidoAjustes, applyCouponToPedido, removeCouponFromPedido, getBancos, getFormasPago, apiFetch, getTasaBySimbolo, getTasasCambio, getPagosByPedido, getPagos, getProducto, getOrdenProduccionDetailed, getAlmacenes, getFormula, getProductos, getFormulas, getCatalogoPaginated, getProductosParaPedido, reactivarPedidoVenta, completarOrdenProduccion, searchPedidos, marcarPedidoPorCobrar, completarPedidoAtomico, getPedidosCuponesResumen, setDescuentoMayorPedido } from "@/integrations/api";
import PaymentByBank from '@/components/PaymentByBank';
import { CasheaDelPedido } from '@/components/CasheaCobro';
import { PagosDelPedido } from '@/components/PagosDelPedido';
import { usePuedeCorregirPagos } from '@/hooks/use-corregir-pagos';
import { ElegirSinPago, MarcaSinPago, type TipoSinPago } from '@/components/PorCobrar';
import { parseApiError, getImageUrl } from '@/lib/utils';
import { Eye, ChevronLeft, ChevronRight, Loader2, User, Phone, FileText, TicketPercent, ClipboardCopy, Store, Truck, Bike, Pencil, Search } from 'lucide-react';
import EditarEntregaDialog from '@/components/EditarEntregaDialog';
import { TableSkeleton } from '@/components/admin-skeletons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from '@/components/ui/badge';
import { format } from 'date-fns';
import { toast } from "sonner";
import ResumenTamanos from '@/components/ResumenTamanos';
import { ordenarPorTamano, esRegalo } from '@/lib/pedidoTamanos';
import { MOTIVOS_RECARGO, opcionRecargo } from '@/lib/recargoPedido';

type AjusteDraft = {
  id?: number | string;
  tipo: 'descuento' | 'recargo';
  modo: 'porcentaje' | 'monto';
  valor: number;
  motivo: string;
  /** Recargo con motivo escrito a mano (opción "Otro" de la lista) */
  motivoOtro?: boolean;
};

type AjustesSummary = {
  ajustes: Array<AjusteDraft & { monto_aplicado: number }>;
  total_base: number;
  total_descuentos: number;
  total_recargos: number;
  total_final: number;
};

const roundMoney = (value: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
};

const computeAjustesSummary = (base: number, list: AjusteDraft[]): AjustesSummary => {
  const baseVal = roundMoney(Number(base) || 0);
  let totalDesc = 0;
  let totalRec = 0;
  const normalized = (Array.isArray(list) ? list : []).map((item) => {
    const tipo = ((item?.tipo || 'descuento') === 'recargo' ? 'recargo' : 'descuento') as AjusteDraft['tipo'];
    const modo = ((item?.modo || 'porcentaje') === 'monto' ? 'monto' : 'porcentaje') as AjusteDraft['modo'];
    const valorNum = roundMoney(Number(item?.valor) || 0);
    const applied = modo === 'porcentaje' ? roundMoney(baseVal * (valorNum / 100)) : roundMoney(valorNum);
    if (tipo === 'descuento') totalDesc += applied;
    else totalRec += applied;
    return { ...item, tipo, modo, valor: valorNum, monto_aplicado: applied };
  });
  totalDesc = roundMoney(totalDesc);
  totalRec = roundMoney(totalRec);
  let totalFinal = roundMoney(baseVal - totalDesc + totalRec);
  if (totalFinal < 0) totalFinal = 0;
  return {
    ajustes: normalized,
    total_base: baseVal,
    total_descuentos: totalDesc,
    total_recargos: totalRec,
    total_final: totalFinal,
  };
};

// Método de entrega con su propio color: morado tienda, turquesa envío nacional, rosado delivery (versión suave,
// estilo nuevo del panel 2026-11-22).
// Colores distintos a los de los estados (ámbar, azul, verde, rojo) y al del cupón.
type EntregaInfo = { etiqueta: string; Icono: typeof Store; etiquetaClase: string; cajaClase: string };
const entregaInfo = (pedido: any): EntregaInfo | null => {
  const type = String(pedido?.tipo_entrega || '');
  if (!type) return null;
  const details = pedido?.datos_entrega || {};
  if (type === 'tienda') {
    return { etiqueta: 'Retiro en tienda', Icono: Store, etiquetaClase: 'border border-violet-500/25 bg-violet-500/[0.07] text-violet-700', cajaClase: 'border-violet-500/20 bg-violet-500/[0.05] text-foreground' };
  }
  if (type === 'envio_nacional') {
    const carrier = details.transportista === 'OTRA' ? details.transportista_otro || 'Otra' : details.transportista || 'MRW';
    return { etiqueta: `Envío nacional · ${carrier}`, Icono: Truck, etiquetaClase: 'border border-cyan-600/25 bg-cyan-600/[0.07] text-cyan-800', cajaClase: 'border-cyan-600/20 bg-cyan-600/[0.05] text-foreground' };
  }
  if (type === 'delivery') {
    return { etiqueta: 'Delivery', Icono: Bike, etiquetaClase: 'border border-pink-600/25 bg-pink-600/[0.06] text-pink-700', cajaClase: 'border-pink-600/20 bg-pink-600/[0.05] text-foreground' };
  }
  return { etiqueta: type, Icono: Truck, etiquetaClase: 'border border-border bg-card text-foreground', cajaClase: 'border-border bg-card text-foreground' };
};

// Cobrar primero, producir después: segunda etiqueta de los pendientes (la calcula el servidor)
const ETIQUETAS_COBRO: Record<string, [string, boolean]> = {
  sin_pago: ['Sin pago', false],
  parcial: ['Pago parcial', false],
  pagado: ['Pagado · por producir', true],
  por_cobrar: ['Por cobrar · por producir', true],
  regalia: ['Regalía · por producir', true],
};
function EtiquetaCobro({ pedido }: { pedido: any }) {
  if (String(pedido?.estado || '').trim().toLowerCase() !== 'pendiente') return null;
  const e = ETIQUETAS_COBRO[String(pedido?.detalle_cobro || '')];
  if (!e) return null;
  const [texto, producir] = e;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-[2px] text-[10.5px] font-medium ${producir ? 'border border-[#bcd3ef] bg-[#eef4fb] text-[#1f4f86]' : 'border border-amber-200 bg-amber-50 text-amber-800'}`}>{texto}</span>
  );
}
// Filtros "Por cobrar" y "Por producir" = partes de Pendiente
const FILTROS_COBRO: Record<string, string> = { 'Por cobrar': 'por_cobrar', 'Por producir': 'por_producir' };
const coincideFiltro = (p: any, filtro: string) => {
  if (!filtro) return true;
  const cobro = FILTROS_COBRO[filtro];
  if (cobro) return String(p?.estado || '').trim().toLowerCase() === 'pendiente' && p?.grupo_cobro === cobro;
  return String(p?.estado || p?.status || '').toLowerCase() === filtro.toLowerCase();
};

// Fidelización: cuántos pedidos completados lleva el cliente y cuánto ha comprado (con descuentos, sin delivery)
function ClienteHistorialBadge({ historial }: { historial?: { pedidos_completados: number; monto_total: number } | null }) {
  if (!historial) return null;
  const n = Number(historial.pedidos_completados || 0);
  if (n === 0) {
    return <span className="whitespace-nowrap rounded-full bg-sky-100 px-2 py-[3px] text-[11px] font-semibold text-sky-800">Cliente nuevo</span>;
  }
  const monto = `$${Number(historial.monto_total || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const frecuente = n >= 5;
  return (
    <span
      title={`Ha comprado ${monto} en ${n} pedido${n === 1 ? '' : 's'} completado${n === 1 ? '' : 's'}`}
      className={`whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold ${frecuente ? 'bg-[#CA9E67] text-white' : 'bg-amber-100 text-amber-900'}`}
    >
      {frecuente ? '★ ' : ''}{n} pedido{n === 1 ? '' : 's'} completado{n === 1 ? '' : 's'} · {monto}
    </span>
  );
}

function EntregaBadge({ pedido, className = '' }: { pedido: any; className?: string }) {
  const info = entregaInfo(pedido);
  if (!info) return null;
  const { Icono } = info;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold ${info.etiquetaClase} ${className}`}>
      <Icono className="h-3 w-3 shrink-0" />
      {info.etiqueta}
    </span>
  );
}

function DireccionResumen({ direccion }: { direccion: string }) {
  const [expandida, setExpandida] = useState(false);
  const puedeExpandir = direccion.length > 100;
  return (
    <div className="mt-0.5 max-w-3xl text-[11px] leading-snug opacity-80">
      <p
        className="break-words"
        style={!expandida && puedeExpandir ? {
          display: '-webkit-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 1,
          overflow: 'hidden',
        } : undefined}
      >
        {direccion}
      </p>
      {puedeExpandir && (
        <button
          type="button"
          className="mt-0.5 font-semibold text-current underline decoration-current/40 underline-offset-2 hover:decoration-current"
          onClick={() => setExpandida((actual) => !actual)}
        >
          {expandida ? 'Ver menos' : 'Ver más'}
        </button>
      )}
    </div>
  );
}

// Líneas del método de entrega para el mensaje de WhatsApp (mismos datos que el detalle del pedido)
// Monto en $ con 2 decimales (acepta números o textos como "5.40"); "—" si no hay dato
const fmtDinero = (valor: any): string => {
  if (valor === null || valor === undefined || valor === '') return '—';
  const n = Number(valor);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : String(valor);
};

const buildDeliveryLines = (pedido: any): string[] => {
  const type = String(pedido?.tipo_entrega || '');
  if (!type) return [];
  const details = pedido?.datos_entrega || {};
  const lines = ['🚚 *Método de entrega*'];
  if (type === 'tienda') {
    lines.push('🏬 Retiro en tienda');
    if (details.sucursal_nombre) lines.push(details.sucursal_nombre);
    if (details.sucursal_direccion) lines.push(`📍 ${details.sucursal_direccion}`);
  } else if (type === 'envio_nacional') {
    const carrier = details.transportista === 'OTRA' ? details.transportista_otro || 'Otra' : details.transportista || 'MRW';
    const agencyCode = details.agencia_codigo || details.agencia_mrw_codigo;
    const agencyAddress = details.agencia_direccion || details.agencia_mrw_direccion;
    lines.push(`📦 Envío nacional por ${carrier}`);
    if (details.estado) lines.push(`🏙️ ${details.ciudad ? `${details.ciudad}, ` : ""}${details.estado}`);
    if (agencyCode) lines.push(`Agencia: ${agencyCode}`);
    if (agencyAddress) lines.push(`📍 ${agencyAddress}`);
  } else if (type === 'delivery') {
    const locationLink = details.ubicacion_link
      || (details.ubicacion_latitud != null && details.ubicacion_longitud != null
        ? `https://www.google.com/maps/search/?api=1&query=${details.ubicacion_latitud},${details.ubicacion_longitud}`
        : null);
    lines.push('🛵 Delivery');
    if (locationLink) lines.push(`📍 Ubicación: ${locationLink}`);
  } else {
    lines.push(type);
  }
  return lines;
};

// Teléfono como lo usan las agencias en Venezuela: 584126695537 → 0412-6695537
const telefonoParaAgencia = (valor: any): string => {
  const raw = String(valor ?? '').trim();
  let digitos = raw.replace(/\D/g, '');
  if (digitos.length === 12 && digitos.startsWith('58')) digitos = `0${digitos.slice(2)}`;
  else if (digitos.length === 10 && digitos.startsWith('4')) digitos = `0${digitos}`;
  if (digitos.length === 11 && digitos.startsWith('0')) return `${digitos.slice(0, 4)}-${digitos.slice(4)}`;
  return raw;
};

// Texto simple (sin emojis) con cliente y entrega, para la agencia de envío o el motorizado
const buildDatosEnvioTexto = (pedido: any): string => {
  const type = String(pedido?.tipo_entrega || '');
  const details = pedido?.datos_entrega || {};
  const nombre = pedido?.nombre_cliente || pedido?.cliente_nombre || '';
  const cedula = pedido?.cedula || pedido?.cliente_cedula || '';
  const telefono = telefonoParaAgencia(pedido?.telefono || pedido?.cliente_telefono || '');
  const lines: string[] = [];
  if (nombre) lines.push(`Destinatario: ${nombre}`);
  if (cedula) lines.push(`Cédula: ${cedula}`);
  if (telefono) lines.push(`Teléfono: ${telefono}`);
  if (type === 'envio_nacional') {
    const carrier = details.transportista === 'OTRA' ? details.transportista_otro || 'Otra' : details.transportista || 'MRW';
    const agencyCode = details.agencia_codigo || details.agencia_mrw_codigo;
    const agencyAddress = details.agencia_direccion || details.agencia_mrw_direccion;
    if (details.estado) lines.push(`Destino: ${details.ciudad ? `${details.ciudad}, ` : ''}${details.estado}`);
    lines.push(`Empresa de envío: ${carrier}`);
    if (agencyCode) lines.push(`Código de agencia: ${agencyCode}`);
    if (agencyAddress) lines.push(`Dirección de la agencia: ${agencyAddress}`);
  } else if (type === 'delivery') {
    const locationLink = details.ubicacion_link
      || (details.ubicacion_latitud != null && details.ubicacion_longitud != null
        ? `https://www.google.com/maps/search/?api=1&query=${details.ubicacion_latitud},${details.ubicacion_longitud}`
        : null);
    if (locationLink) lines.push(`Ubicación: ${locationLink}`);
  }
  return lines.join('\n');
};

const adaptAjusteFromApi = (aj: any): AjusteDraft => {
  const tipo = String(aj?.tipo || '').toLowerCase() === 'recargo' ? 'recargo' : 'descuento';
  const modo = String(aj?.modo || '').toLowerCase() === 'monto' ? 'monto' : 'porcentaje';
  const valor = roundMoney(Number(aj?.valor ?? aj?.monto ?? 0) || 0);
  const motivo = typeof aj?.motivo === 'string' ? aj.motivo : '';
  return {
    id: aj?.id ?? undefined,
    tipo,
    modo,
    valor,
    motivo,
  };
};

// Página guardada de cada pestaña de Pedidos (dura mientras la pestaña del navegador esté abierta)
const CLAVE_PAGINAS_PEDIDOS = 'mirra_pedidos_paginas';
function leerPaginasPedidos(): Record<string, number> {
  try {
    const d = JSON.parse(sessionStorage.getItem(CLAVE_PAGINAS_PEDIDOS) || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch { return {}; }
}

// Ids de los pedidos de la lista (y del abierto), sin repetir y en orden fijo
function idsDePedidos(lista: any[], abierto: number | null): number[] {
  const ids = new Set<number>();
  for (const p of Array.isArray(lista) ? lista : []) {
    const id = Number(p?.id);
    if (Number.isInteger(id) && id > 0) ids.add(id);
  }
  if (abierto && abierto > 0) ids.add(abierto);
  return [...ids].sort((a, b) => a - b);
}

export default function Pedidos() {
  const [pedidos, setPedidos] = useState<any[]>([]);
  // Cada pestaña (Todos, Pendiente, ...) recuerda su propia página mientras el navegador siga abierto
  const paginasPorPestana = useRef<Record<string, number>>(leerPaginasPedidos());
  const [page, setPage] = useState(() => paginasPorPestana.current[''] || 1);
  const [totalPages, setTotalPages] = useState(1);
  // A qué pestaña/filtro corresponde totalPages (para no usar el de la pestaña anterior)
  const [paginacionDe, setPaginacionDe] = useState('');
  const [totalOrders, setTotalOrders] = useState(0);
  const [limit] = useState(12);
  const [loading, setLoading] = useState(true);
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [stats, setStats] = useState({ todos: 0, pendiente: 0, enviado: 0, completado: 0, cancelado: 0, porCobrar: 0, porProducir: 0 });
  // Filtro "solo pedidos con cupón" y resumen de descuentos aplicados
  const [conCupon, setConCupon] = useState(false);
  const [cuponesResumen, setCuponesResumen] = useState<any[]>([]);
  const [cuponesTotales, setCuponesTotales] = useState({ pedidos: 0, descuento: 0 });
  const [newOrdersCount, setNewOrdersCount] = useState<number>(0);
  const [pagosMap, setPagosMap] = useState<Record<number, any[]>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [ajustesDraft, setAjustesDraft] = useState<AjusteDraft[]>([]);
  const [ajustesDirty, setAjustesDirty] = useState(false);
  const [ajustesSaving, setAjustesSaving] = useState(false);
  const [ajustesError, setAjustesError] = useState<string | null>(null);
  // Pedidos que se ven ahora (página o búsqueda) + el abierto: solo de esos se piden los pagos.
  // Antes se bajaban todos los pagos de la historia (1,5 MB) cada 15 s: era lo que más gastaba en Neon.
  const idsVisiblesRef = useRef<number[]>([]);
  const vueltaPagosRef = useRef(0);
  // Refrescar y reconstruir el mapa de pagos por pedido
  const refreshPagosMap = async (ids?: number[]) => {
    const lista = ids ?? idsVisiblesRef.current;
    const vuelta = ++vueltaPagosRef.current;
    if (!lista.length) {
      setPagosMap({});
      return;
    }
    try {
      const pagosAll = await getPagos(lista);
      if (vuelta !== vueltaPagosRef.current) return; // llegó tarde: ya hay una respuesta más nueva
      const pagosList = Array.isArray(pagosAll) ? pagosAll : (pagosAll?.data || []);
      const map: Record<number, any[]> = {};
      for (const pg of pagosList) {
        // soportar varias formas de referenciar el pedido en el objeto pago
        const possible = pg?.pedido_venta_id ?? pg?.pedido_id ?? pg?.pedidoId ?? pg?.venta_id ?? pg?.ventaId ?? pg?.order_id ?? pg?.orderId ?? pg?.pedidoVentaId ?? pg?.pedido?.id ?? pg?.pedidoVenta?.id;
        const pid = Number(possible);
        if (!Number.isFinite(pid) || pid <= 0) continue;
        if (!map[pid]) map[pid] = [];
        map[pid].push(pg);
      }
      setPagosMap(map);
    } catch (e) {
      console.error('Error cargando pagos para pagosMap', e);
    }
  };

  // Helpers y acciones para producir desde una línea del pedido
  function isMateriaAlmacen(a: any) {
    if (!a) return false;
    if (a.es_materia_prima === true) return true;
    const tipo = (a.tipo || '').toString().toLowerCase();
    if (!tipo) return false;
    return tipo.includes('materia') || tipo.includes('materiaprima');
  }


  const navigate = useNavigate();

  // Helper: ordenar pedidos por fecha descendente (más recientes primero)
  const sortPedidosByDateDesc = (list: any[]) => {
    const arr = Array.isArray(list) ? list.slice() : [];
    arr.sort((a: any, b: any) => {
      const da = Date.parse(a?.fecha || a?.created_at || a?.createdAt || '') || 0;
      const db = Date.parse(b?.fecha || b?.created_at || b?.createdAt || '') || 0;
      return db - da;
    });
    return arr;
  };

  const getRowClasses = (_p: any) => {
    return 'transition-colors duration-150 hover:bg-muted/40';
  };

  const statusDotClass = (s: string) => {
    const k = s.toLowerCase();
    if (k === 'pendiente') return 'bg-amber-500';
    if (k === 'por cobrar') return 'bg-amber-400';
    if (k === 'por producir') return 'bg-[#1f4f86]';
    if (k === 'enviado') return 'bg-blue-500';
    if (k === 'completado') return 'bg-green-500';
    if (k === 'cancelado') return 'bg-red-500';
    return 'bg-gray-400';
  };

  const statusBadgeClass = (s: string) => {
    const k = s.toLowerCase();
    if (k === 'pendiente') return 'bg-amber-50 text-amber-800 border border-amber-200';
    if (k === 'enviado') return 'bg-blue-50 text-blue-800 border border-blue-200';
    if (k === 'completado') return 'bg-green-50 text-green-800 border border-green-200';
    if (k === 'cancelado') return 'bg-red-50 text-red-800 border border-red-200';
    return 'bg-muted text-muted-foreground border border-border';
  };

  const fetchStats = async () => {
    try {
      const res = await getPedidosStats();
      // res structure: { Pendiente: 5, Enviado: 2, Completado: 10, Cancelado: 1, Total: 18 }
      setStats({
        todos: res.Total || 0,
        pendiente: res.Pendiente || 0,
        enviado: res.Enviado || 0,
        completado: res.Completado || 0,
        cancelado: res.Cancelado || 0,
        porCobrar: Number(res.PorCobrar || 0),
        porProducir: Number(res.PorProducir || 0),
      });
      setCuponesTotales({
        pedidos: Number(res.CuponesAplicados || 0),
        descuento: Number(res.DescuentoCuponTotal || 0),
      });
    } catch (e) {
      console.error('Error cargando estadísticas', e);
    }
  };

  // Resumen de descuentos por cupón: cuántos pedidos y cuánto se descontó
  const fetchCuponesResumen = async () => {
    try {
      const res = await getPedidosCuponesResumen();
      const list = Array.isArray(res) ? res : (res?.data || []);
      setCuponesResumen(list);
    } catch (e) {
      console.error('Error cargando resumen de cupones', e);
    }
  };

  useEffect(() => {
    if (searchTerm.trim()) return;
    setLoading(true);
    // Cargar pedidos paginados (filtrados por estado si aplica) y luego el mapa de pagos
    (async () => {
      try {
        // Cargar estadísticas solo si es la primera carga o si es necesario refrescar
        // (Opcional: mover a un useEffect separado si no queremos recargar stats al paginar)
        await fetchStats();
        await fetchCuponesResumen();

        const cobroSel = FILTROS_COBRO[selectedStatus];
        const res = await getPedidosPaginated(page, limit, cobroSel ? 'Pendiente' : (selectedStatus || undefined), conCupon, cobroSel);
        // Handle response structure: { data: [], total: 50, page: 1, limit: 12, totalPages: 5 }
        const list = Array.isArray(res) ? res : (res?.data || []);
        setPedidos(sortPedidosByDateDesc(list));

        if (res && typeof res === 'object' && !Array.isArray(res)) {
          setTotalPages(res.totalPages || 1);
          setTotalOrders(res.total || list.length);
          setPaginacionDe(`${selectedStatus}|${conCupon}`);
        }

        // El mapa de pagos lo arma el efecto de idsVisibles (solo de los pedidos de esta página)
      } catch (err) {
        console.error('Error cargando pedidos', err);
        if (err instanceof Error && /401/.test(err.message)) {
          toast.error('No autorizado. Por favor inicia sesión.');
          navigate('/login', { replace: true });
        } else {
          toast.error('No se pudieron cargar los pedidos');
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [navigate, page, limit, selectedStatus, searchTerm, conCupon]);

  // Resultados de búsqueda. La búsqueda la hace el servidor (/pedidos-venta/buscar) y devuelve solo
  // los pedidos que coinciden; antes se descargaban TODOS los pedidos en cada búsqueda.
  // Sin búsqueda, la lista paginada la carga el efecto de arriba (una sola vez, no dos).
  useEffect(() => {
    const term = searchTerm.trim();
    if (!term) {
      setSearchResults([]);
      return;
    }
    let vigente = true;
    const debounceTimer = setTimeout(async () => {
      setLoading(true);
      try {
        const res: any = await searchPedidos(term);
        if (!vigente) return; // ya se escribió otra cosa
        const list = Array.isArray(res) ? res : (res?.data || (res && res.id ? [res] : []));
        setSearchResults(list);
        const shown = list.filter((p: any) => coincideFiltro(p, selectedStatus));
        const shownFinal = conCupon
          ? shown.filter((p: any) => Boolean(p?.cupon_codigo))
          : shown;
        setPedidos(sortPedidosByDateDesc(shownFinal));
        setTotalOrders(shownFinal.length);
        setTotalPages(1);
        setPaginacionDe(`${selectedStatus}|${conCupon}`);
      } catch (err) {
        if (!vigente) return;
        console.error('Error buscando pedidos:', err);
        toast.error('No se pudo buscar');
        setPedidos([]);
        setSearchResults([]);
        setTotalOrders(0);
      } finally {
        if (vigente) setLoading(false);
      }
    }, 300); // espera a que se deje de escribir

    return () => { vigente = false; clearTimeout(debounceTimer); };
  }, [selectedStatus, searchTerm, conCupon]);

  // Guardar la página de la pestaña actual
  useEffect(() => {
    paginasPorPestana.current[selectedStatus] = page;
    try { sessionStorage.setItem(CLAVE_PAGINAS_PEDIDOS, JSON.stringify(paginasPorPestana.current)); } catch { /* sin almacenamiento */ }
  }, [page, selectedStatus]);

  // Cambiar de pestaña: la primera vez empieza en la página 1; si ya se visitó, vuelve a donde se dejó
  const cambiarPestana = (estado: string) => {
    paginasPorPestana.current[selectedStatus] = page;
    setSelectedStatus(estado);
    setPage(paginasPorPestana.current[estado] || 1);
  };

  // Si la página actual quedó más allá de la última (p. ej. porque ahora hay menos pedidos),
  // ir a la última página que sí tiene pedidos en vez de mostrar la lista vacía
  useEffect(() => {
    if (paginacionDe !== `${selectedStatus}|${conCupon}`) return; // aún no llegan los datos de esta pestaña
    if (!loading && totalPages >= 1 && page > totalPages) setPage(totalPages);
  }, [loading, totalPages, page, paginacionDe, selectedStatus, conCupon]);

  // Filtrado local ya no es necesario porque filtramos en servidor
  const visiblePedidos = pedidos;

  // Manejar búsqueda de pedidos
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    // Al enviar el formulario, el efecto se encargará de la búsqueda
    // ya que depende de searchTerm
  };


  // Mapea estado a color de badge
  const estadoColor = (estado: string | undefined) => {
    const s = (estado || '').toString().toLowerCase();
    if (s === 'pendiente') return 'yellow';
    if (s === 'enviado') return 'blue';
    if (s === 'completado') return 'green';
    if (s === 'cancelado') return 'destructive';
    return 'secondary';
  };

  // "Enviado" no se usa en la tienda (ningún botón lo marca); se quitó de las pestañas
  const allStatuses = ['Pendiente', 'Por cobrar', 'Por producir', 'Completado', 'Cancelado'];
  const searchStats = useMemo(() => {
    const counts = { todos: 0, pendiente: 0, enviado: 0, completado: 0, cancelado: 0, porCobrar: 0, porProducir: 0 };
    for (const p of searchResults) {
      counts.todos += 1;
      const k = String(p?.estado || p?.status || '').toLowerCase();
      if (k === 'pendiente') {
        counts.pendiente += 1;
        if (p?.grupo_cobro === 'por_producir') counts.porProducir += 1;
        else if (p?.grupo_cobro === 'por_cobrar') counts.porCobrar += 1;
      }
      else if (k === 'enviado') counts.enviado += 1;
      else if (k === 'completado') counts.completado += 1;
      else if (k === 'cancelado') counts.cancelado += 1;
    }
    return counts;
  }, [searchResults]);
  const chipStats = searchTerm.trim() ? searchStats : stats;
  const countFor = (st: string) => {
    const k = st.toLowerCase();
    if (k === 'pendiente') return chipStats.pendiente;
    if (k === 'por cobrar') return chipStats.porCobrar;
    if (k === 'por producir') return chipStats.porProducir;
    if (k === 'enviado') return chipStats.enviado;
    if (k === 'completado') return chipStats.completado;
    if (k === 'cancelado') return chipStats.cancelado;
    return 0;
  };

  // Notificaciones: usar polling cada 15s (el endpoint SSE no existe en este backend)
  // Polling disabled for pagination efficiency or adjusted to just refresh current page silently?
  // For now, let's disable polling to avoid overwriting pagination state unexpectedly or making too many requests.
  // If real-time updates are needed, we should poll only the current page.
  useEffect(() => {
    const hasActiveFilter = Boolean(selectedStatus) || Boolean(searchTerm.trim());
    if (hasActiveFilter) {
      return undefined;
    }

    let polling: any = null;
    const vuelta = async () => {
      // Pantalla escondida (otra pestaña, minimizada, tablet con la pantalla apagada): no preguntar.
      // Así la base de Neon se puede apagar sola. Al volver a la pantalla se actualiza al momento.
      if (document.hidden) return;
      try {
        const res = await getPedidosPaginated(page, limit, undefined, conCupon);
        const fresh = Array.isArray(res) ? res : (res?.data || []);

        if (Array.isArray(fresh)) {
          const sortedFresh = sortPedidosByDateDesc(fresh);
          setPedidos(sortedFresh);
          idsVisiblesRef.current = idsDePedidos(sortedFresh, selectedPedidoIdRef.current);
          if (res && typeof res === 'object' && !Array.isArray(res)) {
            setTotalPages(res.totalPages || 1);
            setTotalOrders(res.total || fresh.length);
            setPaginacionDe(`|${conCupon}`);
          }
        }

        try { await refreshPagosMap(); } catch (e) { console.debug(e); }
      } catch (e) {
        console.debug(e);
      }
    };
    polling = setInterval(vuelta, 15000);
    const alVolver = () => { if (!document.hidden) void vuelta(); };
    document.addEventListener('visibilitychange', alVolver);

    return () => {
      if (polling) clearInterval(polling);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [page, limit, selectedStatus, searchTerm, conCupon]);

  const fmtCliente = (p: any) => p?.nombre_cliente || p?.cliente_nombre || p?.cliente?.nombre || 'Anónimo';
  const fmtFecha = (p: any) => {
    const val = p?.fecha || p?.created_at || p?.createdAt;
    if (!val) return '-';
    try {
      const raw = String(val);
      // PostgreSQL devuelve TIMESTAMP WITHOUT TIME ZONE sin offset. Es una hora de Caracas.
      const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
      const parsed = new Date(hasTimezone ? raw : `${raw.replace(' ', 'T')}-04:00`);
      return format(parsed, 'dd/MM/yyyy hh:mm a');
    } catch (e) {
      return val;
    }
  };
  const fmtProductosCount = (p: any) => Array.isArray(p?.productos) ? p.productos.length : 0;
  const fmtEstado = (p: any) => p?.estado || p?.status || '-';
  // Etiqueta del cupón aplicado: "MIRRA10 · -$10.00"
  const fmtCupon = (p: any) => {
    const codigo = String(p?.cupon_codigo || '').trim();
    const mayor = roundMoney(p?.descuento_mayor ?? 0);
    if (!codigo && mayor > 0) {
      const pct = Number(p?.descuento_mayor_porcentaje);
      return `Mayor${Number.isFinite(pct) && pct > 0 ? ` ${pct}%` : ''} · -$${mayor.toFixed(2)}`;
    }
    if (!codigo) return '';
    const descuento = roundMoney(p?.descuento_cupon ?? 0);
    if (descuento <= 0) return codigo;
    return `${codigo} · -$${descuento.toFixed(2)}`;
  };
  // Porcentaje del cupón aplicado (para el detalle)
  const fmtCuponPct = (p: any) => {
    const pct = Number(p?.cupon_descuento_porcentaje);
    if (Number.isFinite(pct) && pct > 0) return `${pct}%`;
    const base = roundMoney(p?.total_base ?? 0);
    const desc = roundMoney(p?.descuento_cupon ?? 0);
    if (base > 0 && desc > 0) return `${Math.round((desc / base) * 100)}%`;
    return null;
  };
  const fmtTotal = (p: any) => {
    const base = roundMoney(
      p?.total_base ??
      (typeof p?.total === 'number'
        ? p.total
        : (() => {
          const numeric = Number(p?.total);
          return Number.isFinite(numeric) ? numeric : 0;
        })())
    );
    const descuentos = roundMoney(p?.total_descuentos ?? 0);
    const recargos = roundMoney(p?.total_recargos ?? 0);
    const final = roundMoney(
      p?.total_final ??
      p?.total ??
      (base - descuentos + recargos)
    );

    let label = `$${final.toFixed(2)}`;
    if (descuentos > 0 || recargos > 0) {
      const parts = [`$${base.toFixed(2)}`];
      if (descuentos > 0) parts.push(`- $${descuentos.toFixed(2)}`);
      if (recargos > 0) parts.push(`+ $${recargos.toFixed(2)}`);
      label = `$${final.toFixed(2)} (${parts.join(' ')})`;
    }

    const tasaVal = fmtTasa(p);
    if (tasaVal) {
      const simbolo = p?.tasa_simbolo || (p?.tasa && p.tasa.simbolo) || 'Bs';
      const converted = roundMoney(final * tasaVal);
      label += ` • ${simbolo} ${converted.toFixed(2)}`;
    }

    return label;
  };
  const fmtTasa = (p: any) => {
    const t = p?.tasa_cambio_monto ?? p?.tasa ?? null;
    const n = typeof t === 'number' ? t : (t ? Number(String(t).replace(',', '.')) : null);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const fmtTotalParts = (p: any): { usd: string; bs: string | null } => {
    const base = roundMoney(p?.total_base ?? (typeof p?.total === 'number' ? p.total : (Number(p?.total) || 0)));
    const descuentos = roundMoney(p?.total_descuentos ?? 0);
    const recargos = roundMoney(p?.total_recargos ?? 0);
    const final = roundMoney(p?.total_final ?? p?.total ?? (base - descuentos + recargos));
    const tasaVal = fmtTasa(p);
    const usd = `$${final.toFixed(2)}`;
    if (!tasaVal) return { usd, bs: null };
    const simbolo = p?.tasa_simbolo || (p?.tasa && p.tasa.simbolo) || 'Bs';
    const converted = roundMoney(final * tasaVal);
    return { usd, bs: `${simbolo} ${converted.toFixed(2)}` };
  };

  // Pagado = lo pagado llega al total (pagar de más también cuenta). En "salida" deja pagado y total en $.
  function isPedidoPaid(p: any, salida?: { pagado: number; total: number }) {
    try {
      if (p?.pagado === true || p?.is_paid === true) return true;

      let pagos = Array.isArray(p?.pagos)
        ? p.pagos
        : (Array.isArray(p?.pagos_venta)
          ? p.pagos_venta
          : (Array.isArray(p?.payments) ? p.payments : []));

      try {
        const candidate =
          p?.id ??
          p?.pedido_venta_id ??
          p?.pedidoId ??
          p?.venta_id ??
          p?.ventaId ??
          p?.order_id ??
          p?.orderId;
        const pidNum = Number(candidate);
        if ((!pagos || pagos.length === 0) && pagosMap && Number.isFinite(pidNum) && pidNum > 0) {
          // (antes cualquier pago aquí contaba como pagado completo; ahora se suman abajo)
        }
      } catch (e) {
        // ignore mapping errors
      }

      if ((!pagos || pagos.length === 0) && pagosMap) {
        const candidate =
          p?.id ??
          p?.pedido_venta_id ??
          p?.pedidoId ??
          p?.venta_id ??
          p?.ventaId ??
          p?.order_id ??
          p?.orderId;
        const pidNum = Number(candidate);
        if (Number.isFinite(pidNum) && pidNum > 0) {
          pagos = pagosMap[pidNum] || [];
        }
      }

      if (!pagos || pagos.length === 0) return false;

      const expectedTotal = (() => {
        const candidates = [
          p?.total_final,
          p?.total,
          p?.monto,
          p?.monto_total,
          p?.total_pedido,
        ];
        for (const candidate of candidates) {
          if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate;
          const numeric = Number(candidate);
          if (Number.isFinite(numeric)) return numeric;
        }
        if (typeof p?.total_base === 'number' && Number.isFinite(p.total_base)) {
          const desc = Number(p?.total_descuentos ?? 0);
          const rec = Number(p?.total_recargos ?? 0);
          return roundMoney(p.total_base - (Number.isFinite(desc) ? desc : 0) + (Number.isFinite(rec) ? rec : 0));
        }
        if (Array.isArray(p?.productos) && p.productos.length > 0) {
          return p.productos.reduce((acc: number, it: any) => {
            const price = typeof it.precio_venta === 'number' ? it.precio_venta : Number(it.precio_venta) || 0;
            const qty = typeof it.cantidad === 'number' ? it.cantidad : Number(it.cantidad) || 0;
            return acc + price * qty;
          }, 0);
        }
        return null;
      })();

      if (expectedTotal === null) {
        return pagos.length > 0;
      }

      const tasaVal = fmtTasa(p);
      let sumEq = 0;
      let sumRawMonto = 0;
      for (const pay of pagos) {
        const eq = pay?.equivalencia ?? pay?.equivalente ?? null;
        if (eq !== null && eq !== undefined && Number.isFinite(Number(eq))) {
          sumEq += Number(eq);
          sumRawMonto += Number(pay?.monto ?? pay?.amount ?? 0);
          continue;
        }
        const monto = Number(pay?.monto ?? pay?.amount ?? 0);
        sumRawMonto += monto;
        const tpay = pay?.tasa_monto ?? pay?.tasa ?? pay?.tasa_cambio_monto ?? null;
        const tnum = typeof tpay === 'number' ? tpay : (tpay ? Number(String(tpay).replace(',', '.')) : null);
        const usedT = Number.isFinite(tnum) && tnum > 0 ? tnum : (tasaVal || NaN);
        if (Number.isFinite(monto) && Number.isFinite(usedT) && usedT !== 0) {
          sumEq += monto / usedT;
        }
      }

      const tol = 0.05;
      if ((!Number.isFinite(sumEq) || sumEq === 0) && (!tasaVal || Number.isNaN(Number(tasaVal)))) {
        if (salida) { salida.pagado = sumRawMonto; salida.total = expectedTotal; }
        return Number.isFinite(sumRawMonto) && sumRawMonto >= expectedTotal - tol;
      }
      if (salida) { salida.pagado = sumEq; salida.total = expectedTotal; }
      return Number.isFinite(sumEq) && sumEq >= expectedTotal - tol;
    } catch (e) {
      return false;
    }
  }
  // Detectar si el pedido tiene líneas que requieren producción pero aún no tienen orden creada
  const hasPendingProductionLines = (p: any) => {
    try {
      if (!p) return false;
      const prods = Array.isArray(p.productos) ? p.productos : (Array.isArray(p.lineas) ? p.lineas : []);
      for (const it of prods) {
        const fid = Number(it?.formula_id ?? it?.formulaId ?? it?.formula?.id ?? 0) || 0;
        if (fid && fid > 0) {
          const created = (it?.produccion_creada === true) || Boolean(it?.orden_produccion_id ?? it?.orden_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId);
          if (!created) return true;
        }
      }
      return false;
    } catch (e) {
      return false;
    }
  };
  const [selectedPedido, setSelectedPedido] = useState<any | null>(null);
  const selectedPedidoIdRef = useRef<number | null>(null);
  selectedPedidoIdRef.current = Number(selectedPedido?.id) || null;
  const idsVisibles = idsDePedidos(pedidos, selectedPedidoIdRef.current);
  idsVisiblesRef.current = idsVisibles;
  const clavePagos = idsVisibles.join(',');
  useEffect(() => {
    void refreshPagosMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clavePagos]);
  const [codigoCuponAdmin, setCodigoCuponAdmin] = useState('');
  const [aplicandoCuponAdmin, setAplicandoCuponAdmin] = useState(false);
  const [quitandoCuponAdmin, setQuitandoCuponAdmin] = useState(false);
  const [editandoEntrega, setEditandoEntrega] = useState(false);
  // Al corregir la entrega se actualiza el detalle abierto y la fila de la lista
  const entregaGuardada = (r: { tipo_entrega: string; datos_entrega: any }) => {
    const id = selectedPedido?.id;
    setSelectedPedido((prev: any) => (prev ? { ...prev, ...r } : prev));
    setPedidos((list: any) => (Array.isArray(list) ? list.map((p: any) => (p.id === id ? { ...p, ...r } : p)) : list));
  };
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [canceling, setCanceling] = useState(false);
  // Mostrar el formulario de pago inline dentro del detalle del pedido
  const [showPaymentInline, setShowPaymentInline] = useState(false);
  // Mostrar vista de solo lectura de pagos para pedidos completados
  const [showPaymentsView, setShowPaymentsView] = useState(false);
  // Cobrar primero, producir después (2026-12-21, decisión del dueño): la ventana va en dos partes,
  // "1. Pago" (se guarda el pago o se marca Por cobrar / Regalía) y "2. Producción" (producir y completar).
  // El servidor revisa lo mismo (services/cobroPrimero.js del backend).
  const [parteVentana, setParteVentana] = useState<'pago' | 'prod'>('pago');
  const [completandoProduccion, setCompletandoProduccion] = useState(false);
  const pagosDelSeleccionado: any[] = selectedPedido ? [...(selectedPedido.pagos || []), ...(pagosMap[Number(selectedPedido.id)] || [])] : [];
  const tienePagos = pagosDelSeleccionado.some((p: any) => Number(p?.monto) > 0);
  const estadoSel = String(selectedPedido?.estado || '').trim().toLowerCase();
  const esCompletadoSel = estadoSel.startsWith('complet');
  const esCanceladoSel = estadoSel.startsWith('cancel');
  const cuentaPago = { pagado: 0, total: 0 };
  const pagadoCompleto = selectedPedido ? isPedidoPaid(selectedPedido, cuentaPago) : false;
  // Pagó de más (p. ej. quitaron un perfume después de pagar): se avisa, pero se puede producir
  const pagoDeMas = tienePagos && cuentaPago.total > 0 && cuentaPago.pagado > cuentaPago.total + 0.05 ? roundMoney(cuentaPago.pagado - cuentaPago.total) : 0;
  // Con Cashea no se cambian los perfumes (el servidor también lo bloquea)
  const tieneCashea = pagosDelSeleccionado.some((p: any) => Boolean(p?.cashea_parte));
  const puedeCambiarPerfumes = !esCanceladoSel && !esCompletadoSel && !tieneCashea;
  const marcadoSinPago = !tienePagos && (selectedPedido?.por_cobrar === true || selectedPedido?.regalia === true);
  const puedeProducir = !esCanceladoSel && !esCompletadoSel && (pagadoCompleto || selectedPedido?.por_cobrar === true || selectedPedido?.regalia === true);
  const enPago = esCanceladoSel || parteVentana === 'pago';
  const etiquetaEstado = !selectedPedido || esCompletadoSel || esCanceladoSel ? String(selectedPedido?.estado || '')
    : pagadoCompleto ? 'Pagado · por producir'
      : selectedPedido.por_cobrar === true ? 'Por cobrar · por producir'
        : selectedPedido.regalia === true ? 'Regalía · por producir'
          : String(selectedPedido.estado || '');
  // Al abrir un pedido: si ya está pagado o marcado, se abre en Producción; si no, en Pago
  const idSeleccionado = Number(selectedPedido?.id) || 0;
  useEffect(() => {
    if (!idSeleccionado) return;
    setParteVentana(puedeProducir ? 'prod' : 'pago');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idSeleccionado]);
  // Llevar "Ver pagos" a la vista
  const irAPagos = () => {
    const panel = document.getElementById('payments-view-panel');
    const container = document.getElementById('modal-scroll-container');
    // En teléfono se desliza todo el detalle (no esta zona): ahí basta con llevar el panel a la vista
    if (panel && container && container.scrollHeight > container.clientHeight) {
      container.scrollTo({ top: panel.offsetTop - container.offsetTop - 16, behavior: 'smooth' });
    } else if (panel) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  const puedeCorregirPagos = usePuedeCorregirPagos();
  // Estados para registrar un pago directo (útil para pedidos ya completados)
  const [directMonto, setDirectMonto] = useState<string>('');
  const [directReferencia, setDirectReferencia] = useState<string>('');
  const [directFecha, setDirectFecha] = useState<string>('');
  const [directBancos, setDirectBancos] = useState<any[]>([]);
  const [directFormas, setDirectFormas] = useState<any[]>([]);
  const [directBancoId, setDirectBancoId] = useState<number | null>(null);
  const [directFormaId, setDirectFormaId] = useState<number | null>(null);

  const ensureAjustesFromPedido = React.useCallback((pedido: any) => {
    const ajustesFromApi = Array.isArray(pedido?.ajustes)
      ? pedido.ajustes.map(adaptAjusteFromApi)
      : [];
    setAjustesDraft(ajustesFromApi);
    setAjustesDirty(false);
    setAjustesError(null);
  }, []);

  // Vista previa de los ajustes sin guardar. El descuento del cupón también se resta,
  // igual que hace el backend al calcular el total del pedido.
  const ajustesPreview = React.useMemo(() => {
    const base = Number(selectedPedido?.total_base ?? 0);
    const summary = computeAjustesSummary(base, ajustesDraft);
    const descuentoCupon = roundMoney(selectedPedido?.descuento_cupon ?? 0);
    const descuentoMayor = roundMoney(selectedPedido?.descuento_mayor ?? 0);
    return {
      ...summary,
      descuento_cupon: descuentoCupon,
      descuento_mayor: descuentoMayor,
      total_final: Math.max(0, roundMoney(summary.total_final - descuentoCupon - descuentoMayor)),
    };
  }, [selectedPedido, ajustesDraft]);

  const handleAddAjuste = () => {
    setAjustesDraft((prev) => [
      ...prev,
      { tipo: 'descuento', modo: 'porcentaje', valor: 5, motivo: '' },
    ]);
    setAjustesDirty(true);
  };

  const handleAjusteChange = (index: number, field: keyof AjusteDraft, value: any) => {
    setAjustesDraft((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'valor') {
          const num = Number(value);
          return { ...item, valor: Number.isFinite(num) && num >= 0 ? num : 0 };
        }
        if (field === 'tipo') {
          // Un motivo de la lista de recargos no sirve para un descuento
          const deLista = MOTIVOS_RECARGO.includes(item.motivo);
          return { ...item, tipo: value === 'recargo' ? 'recargo' : 'descuento', motivo: deLista ? '' : item.motivo, motivoOtro: false };
        }
        if (field === 'modo') {
          return { ...item, modo: value === 'monto' ? 'monto' : 'porcentaje' };
        }
        if (field === 'motivo') {
          return { ...item, motivo: String(value ?? ''), motivoOtro: item.tipo === 'recargo' };
        }
        return item;
      })
    );
    setAjustesDirty(true);
  };

  // Motivo de un recargo: uno de la lista, o "otro" para escribirlo
  const handleMotivoRecargo = (index: number, opcion: string) => {
    setAjustesDraft((prev) => prev.map((item, idx) => (idx !== index ? item
      : { ...item, motivo: opcion === 'otro' ? '' : opcion, motivoOtro: opcion === 'otro' })));
    setAjustesDirty(true);
  };

  const handleRemoveAjuste = (index: number) => {
    setAjustesDraft((prev) => prev.filter((_, idx) => idx !== index));
    setAjustesDirty(true);
  };

  const handleResetAjustes = () => {
    if (!selectedPedido) return;
    ensureAjustesFromPedido(selectedPedido);
  };

  const handleSaveAjustes = async () => {
    if (!selectedPedido?.id) {
      toast.error('Selecciona un pedido antes de guardar ajustes');
      return;
    }
    if (ajustesSaving) return;

    const currentId = selectedPedido.id;
    const sanitized = ajustesDraft.map((aj) => ({
      tipo: aj.tipo,
      modo: aj.modo,
      valor: roundMoney(aj.valor),
      motivo: aj.motivo.trim(),
    }));

    if (sanitized.some((aj) => aj.valor <= 0)) {
      setAjustesError('Cada ajuste debe tener un valor mayor a cero.');
      return;
    }
    if (sanitized.some((aj) => !aj.motivo)) {
      setAjustesError('Cada ajuste debe incluir un motivo.');
      return;
    }

    setAjustesError(null);
    setAjustesSaving(true);
    try {
      const response = await updatePedidoAjustes(currentId, sanitized);
      const ajustesResponse = Array.isArray(response?.ajustes) ? response.ajustes : [];
      const adapted = ajustesResponse.map(adaptAjusteFromApi);

      setSelectedPedido((prev) => {
        if (!prev || prev.id !== currentId) return prev;
        const total_base = roundMoney(response?.total_base ?? prev.total_base ?? prev.total ?? 0);
        const total_descuentos = roundMoney(response?.total_descuentos ?? prev.total_descuentos ?? 0);
        const total_recargos = roundMoney(response?.total_recargos ?? prev.total_recargos ?? 0);
        const total_final = roundMoney(response?.total_final ?? response?.total ?? prev.total_final ?? prev.total ?? 0);
        return {
          ...prev,
          ajustes: ajustesResponse,
          total_base,
          total_descuentos,
          total_recargos,
          total_final,
          total: total_final,
        };
      });

      setPedidos((list) =>
        list.map((p) => {
          if (p.id !== currentId) return p;
          const total_base = roundMoney(response?.total_base ?? p.total_base ?? p.total ?? 0);
          const total_descuentos = roundMoney(response?.total_descuentos ?? p.total_descuentos ?? 0);
          const total_recargos = roundMoney(response?.total_recargos ?? p.total_recargos ?? 0);
          const total_final = roundMoney(response?.total_final ?? response?.total ?? p.total_final ?? p.total ?? 0);
          return {
            ...p,
            ajustes: ajustesResponse,
            total_base,
            total_descuentos,
            total_recargos,
            total_final,
            total: total_final,
          };
        })
      );

      setAjustesDraft(adapted);
      setAjustesDirty(false);
      setAjustesError(null);
      toast.success('Ajustes actualizados');
    } catch (err: any) {
      const message = parseApiError(err) || (err?.message ?? 'Error guardando ajustes');
      setAjustesError(message);
      toast.error(message);
    } finally {
      setAjustesSaving(false);
    }
  };

  const persistedTotals = React.useMemo(() => {
    if (!selectedPedido) return { base: 0, descuentos: 0, descuentosAjustes: 0, recargos: 0, final: 0 };
    const base = roundMoney(selectedPedido?.total_base ?? selectedPedido?.total ?? 0);
    const descuentos = roundMoney(selectedPedido?.total_descuentos ?? 0);
    // total_descuentos del backend incluye el cupón y el descuento al mayor; esos ya tienen su propia línea
    const descuentosAjustes = Math.max(0, roundMoney(
      descuentos - roundMoney(selectedPedido?.descuento_cupon ?? 0) - roundMoney(selectedPedido?.descuento_mayor ?? 0),
    ));
    const recargos = roundMoney(selectedPedido?.total_recargos ?? 0);
    const final = roundMoney(selectedPedido?.total_final ?? selectedPedido?.total ?? base);
    return { base, descuentos, descuentosAjustes, recargos, final };
  }, [selectedPedido]);

  const copiarPedidoParaWhatsApp = async () => {
    if (!selectedPedido) return;
    if (ajustesDirty) {
      toast.error('Guarda los descuentos o recargos antes de copiar el pedido');
      return;
    }

    const customerName = String(selectedPedido.nombre_cliente || selectedPedido.cliente_nombre || 'cliente')
      .trim()
      .split(/\s+/)[0];
    const products = Array.isArray(selectedPedido.productos) ? selectedPedido.productos : [];
    if (products.length === 0) {
      toast.error('Este pedido no tiene productos para copiar');
      return;
    }

    // Agrupados por Set toda ocasión si el pedido trae sets (igual que el WhatsApp del cliente)
    const productLines = lineasConSets(products, (product: any) => product.set_etiqueta, (product: any) => {
      const name = String(
        product.producto_nombre
        || product.nombre_producto
        || product.producto?.nombre
        || product.producto?.name
        || product.nombre
        || product.name
        || 'Producto',
      ).trim();
      const quantity = Number(product.cantidad);
      // Cantidad siempre y en negrita, igual que el tamaño (pedido del dueño 2026-12-21)
      return `• ${nombreConMlNegrita(name)}${Number.isFinite(quantity) && quantity > 0 ? ` *× ${quantity}*` : ''}${esRegalo(product) ? ' *(regalo)*' : ''}`;
    });
    const exchangeRate = fmtTasa(selectedPedido);
    // Montos en $ y, si el pedido tiene tasa, también en Bs: "$29,10 (Bs 247,35)"
    // (mismo formato que el mensaje de WhatsApp que envía el cliente desde la web)
    const formatNumber = (amount: number) => roundMoney(amount).toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const money = (amount: number) => (exchangeRate
      ? `$${formatNumber(amount)} (Bs ${formatNumber(amount * exchangeRate)})`
      : `$${formatNumber(amount)}`);
    const breakdown: string[] = [];
    const savedAdjustments = Array.isArray(selectedPedido.ajustes)
      ? selectedPedido.ajustes.map(adaptAjusteFromApi)
      : [];
    const appliedAdjustments = computeAjustesSummary(persistedTotals.base, savedAdjustments).ajustes;

    if (persistedTotals.base > 0) {
      breakdown.push(`Subtotal: ${money(persistedTotals.base)}`);
    }

    const couponDiscount = roundMoney(selectedPedido.descuento_cupon ?? 0);
    if (couponDiscount > 0) {
      const couponCode = String(selectedPedido.cupon_codigo || '').trim();
      const couponPercent = fmtCuponPct(selectedPedido);
      breakdown.push(`🎟️ Cupón${couponCode ? ` ${couponCode}` : ''}${couponPercent ? ` (${couponPercent})` : ''}: - ${money(couponDiscount)}`);
    }

    const wholesaleDiscount = roundMoney(selectedPedido.descuento_mayor ?? 0);
    if (wholesaleDiscount > 0) {
      const pct = Number(selectedPedido.descuento_mayor_porcentaje);
      breakdown.push(`🎁 Descuento al mayor${Number.isFinite(pct) && pct > 0 ? ` (${pct}%)` : ''}: - ${money(wholesaleDiscount)}`);
    }

    for (const adjustment of appliedAdjustments) {
      const amount = adjustment.modo === 'porcentaje'
        ? roundMoney(persistedTotals.base * (adjustment.valor / 100))
        : roundMoney(adjustment.valor);
      const isDiscount = adjustment.tipo === 'descuento';
      const valueLabel = adjustment.modo === 'porcentaje' ? ` ${adjustment.valor}%` : '';
      const reason = adjustment.motivo ? ` (${adjustment.motivo})` : '';
      breakdown.push(
        `${isDiscount ? '➖ Descuento' : '➕ Recargo'}${valueLabel}${reason}: ${isDiscount ? '-' : '+'} ${money(amount)}`,
      );
    }

    const deliveryLines = buildDeliveryLines(selectedPedido);
    const message = [
      `¡Hola, ${customerName}! 👋✨`,
      'Recibimos tu pedido y queremos confirmarlo contigo.',
      '',
      `🧾 *Pedido #${selectedPedido.id}*`,
      '',
      '🛍️ *Productos*',
      ...productLines,
      '',
      '💰 *Resumen*',
      ...breakdown,
      `*Total a pagar: ${money(persistedTotals.final)}*`,
      ...(deliveryLines.length > 0 ? ['', ...deliveryLines] : []),
      '',
      'Por favor, confírmanos si todo está correcto ✅',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(message);
      toast.success('Pedido copiado para enviar por WhatsApp');
    } catch (error) {
      console.error('No se pudo copiar el pedido al portapapeles:', error);
      toast.error('No se pudo copiar el pedido. Revisa los permisos del navegador.');
    }
  };

  const copiarDatosEnvio = async () => {
    if (!selectedPedido) return;
    try {
      await navigator.clipboard.writeText(buildDatosEnvioTexto(selectedPedido));
      toast.success(String(selectedPedido.tipo_entrega) === 'delivery' ? 'Datos del delivery copiados' : 'Datos de envío copiados');
    } catch (error) {
      console.error('No se pudieron copiar los datos de envío:', error);
      toast.error('No se pudieron copiar los datos. Revisa los permisos del navegador.');
    }
  };

  // Datos del cupón aplicado al pedido abierto
  const cuponDetalle = React.useMemo(() => {
    if (!selectedPedido) return null;
    const codigo = String(selectedPedido?.cupon_codigo || '').trim();
    const descuento = roundMoney(selectedPedido?.descuento_cupon ?? 0);
    if (!codigo || descuento <= 0) return null;
    return {
      codigo,
      descuento,
      pct: fmtCuponPct(selectedPedido),
      colaborador: selectedPedido?.cupon_colaborador_nombre || null,
      descripcion: selectedPedido?.cupon_descripcion || null,
    };
  }, [selectedPedido]);

  // Descuento al mayor del pedido abierto
  // (quitado = se le quitó en el panel, por ejemplo porque paga con Cashea)
  const mayorDetalle = React.useMemo(() => {
    if (!selectedPedido) return null;
    const descuento = roundMoney(selectedPedido?.descuento_mayor ?? 0);
    const quitado = Boolean(selectedPedido?.descuento_mayor_quitado);
    if (descuento <= 0 && !quitado) return null;
    const pct = Number(selectedPedido?.descuento_mayor_porcentaje);
    return { descuento, quitado, pct: Number.isFinite(pct) && pct > 0 ? `${pct}%` : null };
  }, [selectedPedido]);

  const [cambiandoMayor, setCambiandoMayor] = useState(false);
  const cambiarDescuentoMayor = async (aplicar: boolean) => {
    if (!selectedPedido || cambiandoMayor) return;
    if (!aplicar && !window.confirm('¿Quitar el descuento al mayor de este pedido? El total sube al precio normal.')) return;
    setCambiandoMayor(true);
    try {
      const id = Number(selectedPedido.id);
      await setDescuentoMayorPedido(id, aplicar);
      toast.success(aplicar ? 'Descuento al mayor aplicado de nuevo' : 'Descuento al mayor quitado');
      // Total nuevo en el listado y detalle recargado completo (pagos y estado "Pagado" según el total nuevo)
      const fresh = await getPedidoVenta(id);
      setPedidos((list) => (Array.isArray(list) ? list.map((p: any) => (p.id === id ? { ...p, ...fresh } : p)) : list));
      await openDetalle(id);
    } catch (error) {
      toast.error(parseApiError(error) || 'No se pudo cambiar el descuento al mayor');
    } finally {
      setCambiandoMayor(false);
    }
  };

  const tasaActual = fmtTasa(selectedPedido);
  const tasaSimbolo = selectedPedido?.tasa_simbolo || (selectedPedido?.tasa && selectedPedido.tasa.simbolo) || 'Bs';
  const [directLoading, setDirectLoading] = useState(false);
  // Ordenes de producción detalladas asociadas al pedido abierto
  const [ordenesDetailed, setOrdenesDetailed] = useState<any[]>([]);
  // Mapa por id de orden -> detalle (para lookup rápido cuando la línea referencia una orden_id)
  const [ordenDetailsMap, setOrdenDetailsMap] = useState<Record<number, any>>({});
  // Cache de info de materias primas (opcional)
  const [materiasCostMap, setMateriasCostMap] = useState<Record<number, any>>({});

  // Estados para modal de producir desde línea del pedido
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [prodLine, setProdLine] = useState<any | null>(null);
  const [prodCantidad, setProdCantidad] = useState<number>(1);
  const [prodAlmacenes, setProdAlmacenes] = useState<any[]>([]);
  const [prodSelectedAlmacen, setProdSelectedAlmacen] = useState<number | null>(null);
  const [prodSubmitting, setProdSubmitting] = useState(false);
  const [prodComponents, setProdComponents] = useState<any[]>([]);
  // Estados para eliminar línea de pedido
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteLine, setDeleteLine] = useState<any | null>(null);
  // Unidades a quitar de la línea (solo se pregunta si la línea tiene más de 1 unidad)
  const [deleteUnits, setDeleteUnits] = useState('1');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  // Estados para agregar producto al pedido
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addProductId, setAddProductId] = useState<number | null>(null);
  const [addCantidad, setAddCantidad] = useState<number>(1);
  const [addPrecio, setAddPrecio] = useState<number | null>(null);
  const [presentacionesOptions, setPresentacionesOptions] = useState<any[]>([]);
  const [addPresentacionId, setAddPresentacionId] = useState<number | null>(null);
  const [productosOptions, setProductosOptions] = useState<any[]>([]);
  const [productSearchTerm, setProductSearchTerm] = useState<string>('');
  const [productSearchLoading, setProductSearchLoading] = useState<boolean>(false);
  const [showProductDropdown, setShowProductDropdown] = useState<boolean>(false);
  const [addSubmitting, setAddSubmitting] = useState<boolean>(false);
  // Cuando cambie la cantidad a producir, recalcular las cantidades sugeridas
  // Cuando cambie la cantidad a producir, recalcular las cantidades sugeridas
  useEffect(() => {
    // Usar el updater de estado para evitar leer `prodComponents` desde el closure
    setProdComponents((prev) => {
      try {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        const qty = Number(prodCantidad || 0);
        return prev.map((c) => {
          const unit = Number(c?.cantidad_por_unidad ?? 0) || 0;
          const newVal = Number((unit * qty).toFixed(2));
          return { ...c, cantidad_editable: newVal };
        });
      } catch (e) {
        console.debug('prodComponents recalc error', e);
        return prev;
      }
    });
  }, [prodCantidad]);
  // Helpers para producir desde una línea del pedido (moved aquí para tener acceso a hooks)
  async function openProduceModalForLine(line: any) {
    setProdLine(line);
    setProdCantidad(Number(line?.cantidad ?? 1) || 1);
    setProdSelectedAlmacen(null);
    setProdAlmacenes([]);
    setProdModalOpen(true);
    try {
      const ares = await getAlmacenes();
      const list = Array.isArray(ares) ? ares : (ares?.data || []);
      const ventaList = list.filter((a: any) => !isMateriaAlmacen(a));
      setProdAlmacenes(ventaList);
      // Preferir el almacén asociado al pedido/linea si existe
      let preferido: number | null = null;
      try {
        const cand = line?.almacen_id ?? line?.almacen_venta_id ?? line?.almacenVentaId ?? selectedPedido?.almacen_id ?? selectedPedido?.almacen_venta_id ?? selectedPedido?.almacenId ?? null;
        if (cand) preferido = Number(cand);
      } catch (e) { console.debug(e); }
      const venta = ventaList.find((a: any) => Number(a.id) === Number(preferido)) || ventaList.find((a: any) => a.tipo === 'Venta') || ventaList[0];
      setProdSelectedAlmacen(venta ? venta.id : null);
      // Si la línea no trae componentes, intentar cargar la fórmula asociada para mostrar componentes
      let fetchedFormula: any = null;
      try {
        const fid = Number(line?.formula_id ?? line?.formula?.id ?? 0);
        if (fid && (!Array.isArray(line?.componentes) || line.componentes.length === 0)) {
          try {
            fetchedFormula = await getFormula(fid);
            if (fetchedFormula) setProdLine((prev: any) => ({ ...prev, formula_fetched: fetchedFormula }));
          } catch (err) {
            console.debug('Error fetching formula', err);
          }
        }
      } catch (e) { console.debug(e); }

      // Preparar componentes editables para el modal (usar los de la línea o los de la fórmula fetch)
      try {
        const comps = Array.isArray(line?.componentes) && line.componentes.length > 0
          ? line.componentes
          : (fetchedFormula?.componentes ?? line?.formula?.componentes ?? []);
        let initial = (Array.isArray(comps) ? comps : []).map((c: any) => {
          const unit = Number(c?.cantidad_por_unidad ?? c?.cantidad ?? 0) || 0;
          const cantidad_init = unit * (Number(line?.cantidad ?? prodCantidad) || 1);
          return {
            materia_prima_id: Number(c?.materia_prima_id ?? c?.id ?? 0) || null,
            nombre: c?.materia_prima_nombre ?? c?.materia_nombre ?? c?.nombre ?? null,
            unidad: c?.unidad ?? c?.u ?? '',
            cantidad_por_unidad: unit,
            cantidad_editable: Number(Number(cantidad_init).toFixed(2)),
          };
        });

        // Resolver nombres faltantes consultando getProducto y poblar materiasCostMap
        try {
          const missingIds = Array.from(new Set(initial.filter((c) => (!c.nombre || c.nombre === null) && c.materia_prima_id).map((c) => Number(c.materia_prima_id))));
          if (missingIds.length > 0) {
            const fetched = await Promise.all(missingIds.map((id) => getProducto(id).catch(() => null)));
            const fetchedMap: Record<number, any> = {};
            fetched.forEach((res: any, i: number) => {
              const id = missingIds[i];
              if (res) fetchedMap[id] = { nombre: res.nombre ?? res.name ?? null };
            });
            if (Object.keys(fetchedMap).length > 0) setMateriasCostMap((prev) => ({ ...(prev || {}), ...(fetchedMap || {}) }));
            // Aplicar nombres resueltas a la lista local
            initial = initial.map((c) => {
              const id = Number(c.materia_prima_id ?? 0) || 0;
              if ((!c.nombre || c.nombre === null) && fetchedMap[id] && fetchedMap[id].nombre) {
                return { ...c, nombre: fetchedMap[id].nombre };
              }
              return c;
            });
          }
        } catch (err) {
          console.debug('Error resolviendo nombres de materias en modal', err);
        }

        setProdComponents(initial);
      } catch (e) {
        console.debug('No se pudieron cargar almacenes para producción', e);
      }
    } catch (e) {
      console.debug('openProduceModalForLine error', e);
    }
  }

  async function handleProduceFromLine() {
    if (!prodLine) return;
    const formulaId = Number(prodLine?.formula_id ?? prodLine?.formula?.id ?? 0);
    if (!formulaId || Number.isNaN(formulaId) || formulaId <= 0) {
      toast.error('La línea no tiene asociado una fórmula válida para producir');
      return;
    }
    if (!prodSelectedAlmacen) { toast.error('No se pudo determinar el almacén destino para esta producción'); return; }
    if (!prodCantidad || Number(prodCantidad) <= 0) { toast.error('Ingrese una cantidad válida (>0)'); return; }
    setProdSubmitting(true);
    try {
      // intentar crear y capturar la respuesta (para obtener id de orden)
      let createdResp: any = null;
      let creationPath = 'none';
      // construir payload genérico a usar en el endpoint de ordenes-produccion
      const payload: any = {
        formula_id: formulaId,
        cantidad: Number(prodCantidad),
        almacen_venta_id: Number(prodSelectedAlmacen),
        producto_terminado_id: Number(prodLine?.producto_id ?? prodLine?.producto?.id ?? prodLine?.producto_terminado_id ?? 0) || undefined,
        // Siempre ligada al pedido: para completarlo, el servidor exige la producción de ESE pedido
        pedido_venta_id: selectedPedido?.id ? Number(selectedPedido.id) : undefined,
        // El servidor exige el estado; sin él esta creación siempre fallaba
        estado: 'Pendiente',
        componentes: Array.isArray(prodComponents) ? prodComponents.map((c: any) => ({
          materia_prima_id: Number(c?.materia_prima_id ?? 0) || null,
          cantidad: Number(c?.cantidad_editable ?? c?.cantidad_por_unidad ?? 0) || 0,
          unidad: c?.unidad ?? undefined,
        })) : undefined,
      };
      // Preferir endpoint específico para crear orden desde línea de pedido si disponemos de pedido y línea
      if (selectedPedido?.id && prodLine?.id) {
        try {
          createdResp = await apiFetch(`/pedidos-venta/${selectedPedido.id}/lineas/${prodLine.id}/ordenes-produccion`, { method: 'POST', body: JSON.stringify(payload) });
          creationPath = 'line';
        } catch (errLine: any) {
          // Intentar interpretar errores esperados del backend
          try {
            const txt = String(errLine?.message || errLine || '');
            const parsed = JSON.parse(txt);
            if (parsed && parsed.code === 'MISSING_FORMULA') {
              toast.error('La línea no tiene fórmula asociada (MISSING_FORMULA)');
              setProdSubmitting(false);
              return;
            }
            if (parsed && parsed.code === 'ALREADY_CREATED') {
              toast.error('La línea ya tiene una orden creada (ALREADY_CREATED)');
              setProdSubmitting(false);
              return;
            }
          } catch (e) {
            // no-op: no pudimos parsear JSON, continuar con fallback
          }
          // si el endpoint de línea falló por otra razón, seguiremos con creación general abajo
        }
      }

      if (!createdResp) {
        // Ya no se usa "Producir" de Fórmulas como último recurso: esa producción no queda ligada
        // al pedido y después el pedido no se podría completar.
        createdResp = await apiFetch('/ordenes-produccion', { method: 'POST', body: JSON.stringify(payload) });
        creationPath = 'general';
      }

      toast.success('Producción creada');

      // Intentar forzar la actualización de los componentes si se enviaron personalizados.
      // Esto corrige el caso donde el endpoint de creación ignora el body de componentes.
      try {
        let createdId: number | null = null;
        if (creationPath === 'line') {
          const o = createdResp?.orden_produccion ?? createdResp?.orden ?? createdResp?.orden_produccion ?? null;
          createdId = Number(o?.id ?? o?.orden_id ?? null) || null;
        } else {
          createdId = Number(createdResp?.id ?? createdResp?.orden_id ?? createdResp?.orden?.id ?? null) || null;
        }

        if (createdId && payload.componentes && Array.isArray(payload.componentes) && payload.componentes.length > 0) {
          console.debug('Force-updating components for Order', createdId, payload.componentes);
          // Enviamos PUT para asegurar que los componentes sean los editados
          await apiFetch(`/ordenes-produccion/${createdId}`, { method: 'PUT', body: JSON.stringify({ componentes: payload.componentes }) });
        }
      } catch (eUpdate) {
        console.warn('No se pudieron actualizar los componentes de la orden creada', eUpdate);
      }

      // extraer id de la respuesta en varias formas posibles y actualizar UI según la ruta usada
      try {
        // Si la creación fue por endpoint de línea, el backend puede devolver { orden_produccion, linea_actualizada }
        if (creationPath === 'line') {
          const ordenObj = createdResp?.orden_produccion ?? createdResp?.orden ?? createdResp?.orden_produccion ?? null;
          const linea = createdResp?.linea_actualizada ?? createdResp?.linea ?? createdResp?.linea_actual ?? null;
          const ordenId = Number(ordenObj?.id ?? ordenObj?.orden_id ?? null) || null;
          if (selectedPedido && prodLine) {
            const updatedProductos = (selectedPedido.productos || []).map((p: any) => {
              // preferir match por id de línea (linea.id), luego por producto+cantidad
              if (linea && Number(linea.id) && Number(p.id) && Number(p.id) === Number(linea.id)) {
                return { ...p, produccion_creada: true, orden_id: linea.orden_produccion_id ?? ordenId ?? p.orden_id ?? p.orden_produccion_id ?? null };
              }
              // fallback: si prodLine coincide con p según heurística previa
              const matchLine = (a: any, b: any) => {
                try {
                  if (!a || !b) return false;
                  if (a.id && b.id && Number(a.id) === Number(b.id)) return true;
                  const aPid = a.producto_id ?? a.productoId ?? a.producto ?? a.producto_id;
                  const bPid = b.producto_id ?? b.productoId ?? b.producto ?? b.producto_id;
                  if (aPid && bPid && Number(aPid) === Number(bPid)) {
                    const aq = Number(a.cantidad ?? a.qty ?? 0);
                    const bq = Number(b.cantidad ?? b.qty ?? 0);
                    if (Number.isFinite(aq) && Number.isFinite(bq) && aq === bq) return true;
                  }
                  if (a.nombre && b.nombre && String(a.nombre) === String(b.nombre)) {
                    const aq = Number(a.cantidad ?? a.qty ?? 0);
                    const bq = Number(b.cantidad ?? b.qty ?? 0);
                    if (Number.isFinite(aq) && Number.isFinite(bq) && aq === bq) return true;
                  }
                  return false;
                } catch (e) { return false; }
              };
              if (matchLine(p, prodLine)) {
                return { ...p, produccion_creada: true, orden_id: linea?.orden_produccion_id ?? ordenId ?? p.orden_id ?? p.orden_produccion_id ?? null };
              }
              return p;
            });
            const newSelected = { ...selectedPedido, productos: updatedProductos };
            setSelectedPedido(newSelected);
            setPedidos((list) => (Array.isArray(list) ? list.map((pp: any) => (pp.id === newSelected.id ? { ...pp, productos: updatedProductos } : pp)) : list));
          }
        } else {
          // creación general: createdResp puede ser la orden creada
          const ordenId = Number(createdResp?.id ?? createdResp?.orden_id ?? createdResp?.orden?.id ?? null) || null;
          if (selectedPedido && prodLine) {
            const matchLine = (a: any, b: any) => {
              try {
                if (!a || !b) return false;
                if (a.id && b.id && Number(a.id) === Number(b.id)) return true;
                const aPid = a.producto_id ?? a.productoId ?? a.producto ?? a.producto_id;
                const bPid = b.producto_id ?? b.productoId ?? b.producto ?? b.producto_id;
                if (aPid && bPid && Number(aPid) === Number(bPid)) {
                  const aq = Number(a.cantidad ?? a.qty ?? 0);
                  const bq = Number(b.cantidad ?? b.qty ?? 0);
                  if (Number.isFinite(aq) && Number.isFinite(bq) && aq === bq) return true;
                }
                if (a.nombre && b.nombre && String(a.nombre) === String(b.nombre)) {
                  const aq = Number(a.cantidad ?? a.qty ?? 0);
                  const bq = Number(b.cantidad ?? b.qty ?? 0);
                  if (Number.isFinite(aq) && Number.isFinite(bq) && aq === bq) return true;
                }
                return false;
              } catch (e) { return false; }
            };

            const updatedProductos = (selectedPedido.productos || []).map((p: any) => {
              if (matchLine(p, prodLine)) {
                return { ...p, produccion_creada: true, orden_id: ordenId ?? p.orden_id ?? p.orden_produccion_id ?? null };
              }
              return p;
            });
            const newSelected = { ...selectedPedido, productos: updatedProductos };
            setSelectedPedido(newSelected);
            setPedidos((list) => (Array.isArray(list) ? list.map((pp: any) => (pp.id === newSelected.id ? { ...pp, productos: updatedProductos } : pp)) : list));
          }
        }
      } catch (e) { console.debug('Error actualizando UI tras crear producción', e); }

      setProdModalOpen(false);
      // refrescar detalle abierto para que aparezcan las órdenes/componentes (opcional)
      if (selectedPedido?.id) await openDetalle(selectedPedido.id);
    } catch (err) {
      console.error('Error creando producción desde pedido', err);
      toast.error(parseApiError(err) || 'No se pudo crear la producción');
    } finally {
      setProdSubmitting(false);
    }
  }
  const makeClientUid = () => {
    try {
      // cross-env global crypto typings — runtime-guarded
      if (typeof globalThis !== 'undefined' && (globalThis as any).crypto && typeof (globalThis as any).crypto.randomUUID === 'function') return (globalThis as any).crypto.randomUUID();
      if (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function') return (crypto as any).randomUUID();
    } catch (e) { console.debug('makeClientUid error', e); }
    return `cu_${Date.now()}_${Math.floor(Math.random() * 1000000)}`;
  };
  // Guard para evitar crear pagos duplicados desde el formulario directo
  const directInFlight = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    // cargar opciones para el formulario directo
    (async () => {
      try {
        const [b, f] = await Promise.all([getBancos(), getFormasPago()]);
        const bancosList = Array.isArray(b) ? b : (b?.data || []);
        const formasList = Array.isArray(f) ? f : (f?.data || []);
        setDirectBancos(bancosList);
        setDirectFormas(formasList);
      } catch (e) {
        // ignore
      }
    })();
  }, []);

  // Perfumes para "Agregar producto": con los ocultos de la tienda y sin agotados (lista del panel).
  // Si esa lista falla (p. ej. el servidor aún no la tiene), se usa el catálogo de la tienda sin agotados.
  const productosParaAgregar = async (q?: string, limit = 1000) => {
    try {
      return await getProductosParaPedido({ q, limit });
    } catch (errPanel) {
      console.debug('getProductosParaPedido falló, usando el catálogo de la tienda:', errPanel);
      const res: any = await getCatalogoPaginated({ q, includeOutOfStock: true, limit });
      const list = Array.isArray(res) ? res : (res?.items || res?.data || []);
      return (list || [])
        .filter((p: any) => !p.agotado)
        .map((p: any) => ({ ...p, formulas: Array.isArray(p.formulas) ? p.formulas.filter((f: any) => !f.agotada) : p.formulas }));
    }
  };

  // Cargar lista de productos para agregar (cuando se abre el modal)
  const loadProductosOptions = async (force = false) => {
    try {
      if (!force && Array.isArray(productosOptions) && productosOptions.length > 0) return;
      try {
        setProductosOptions(await productosParaAgregar());
        return;
      } catch (errCat) {
        console.debug('La lista de productos para agregar falló, intentando fallback a /productos:', errCat);
      }

      const res = await getProductos();
      const list = Array.isArray(res) ? res : (res?.data || res?.items || []);
      setProductosOptions(list || []);
    } catch (e) {
      console.debug('Error cargando productos para selector', e);
      setProductosOptions([]);
    }
  };

  // Debounced search: cuando el usuario escribe en el campo de búsqueda del modal
  useEffect(() => {
    let mounted = true;
    const term = (productSearchTerm || '').toString().trim();
    const handle = setTimeout(async () => {
      if (!mounted) return;
      if (!term || term.length < 2) {
        // si el término es muy corto, mostrar la lista cargada inicialmente
        // (no disparar búsqueda en servidor)
        return;
      }
      setProductSearchLoading(true);
      try {
        const list = await productosParaAgregar(term, 50);
        if (!mounted) return;
        setProductosOptions(list || []);
        setShowProductDropdown(true);
      } catch (err) {
        console.debug('Error buscando productos:', err);
      } finally {
        if (mounted) setProductSearchLoading(false);
      }
    }, 300);
    return () => { mounted = false; clearTimeout(handle); };
  }, [productSearchTerm]);

  const loadPresentacionesForProduct = async (productId: number) => {
    try {
      // Si el catálogo ya devolvió fórmulas adjuntas al producto, las usamos directamente
      const prod = (productosOptions || []).find((p: any) => Number(p.id) === Number(productId));
      if (prod) {
        const variantes = Array.isArray(prod.formulas) && prod.formulas.length > 0 ? prod.formulas : (Array.isArray(prod.tamanos) ? prod.tamanos : []);
        if (Array.isArray(variantes) && variantes.length > 0) {
          const opts = variantes.map((f: any) => ({ id: f.id, nombre: f.nombre ?? f.titulo ?? f.nombre ?? `#${f.id}`, precio_venta: f.precio_venta ?? f.precio ?? f.precio_calculado ?? null }));
          setPresentacionesOptions(opts);
          setAddPresentacionId(opts.length > 0 ? opts[0].id : null);
          setAddPrecio(opts.length > 0 ? (opts[0].precio_venta ?? null) : null);
          return;
        }
      }

      // Fallback: obtener fórmulas globalmente y filtrar
      const res = await getFormulas();
      const list = Array.isArray(res) ? res : (res?.data || res?.items || []);
      const matches = (list || []).filter((f: any) => Number(f.producto_terminado_id ?? f.producto_id) === Number(productId));
      const opts = matches.map((f: any) => ({ id: f.id, nombre: f.nombre ?? `#${f.id}`, precio_venta: f.precio_venta ?? null }));
      setPresentacionesOptions(opts);
      setAddPresentacionId(opts.length > 0 ? opts[0].id : null);
      setAddPrecio(opts.length > 0 ? (opts[0].precio_venta ?? null) : null);
    } catch (e) {
      console.debug('Error cargando presentaciones', e);
      setPresentacionesOptions([]);
      setAddPresentacionId(null);
      setAddPrecio(null);
    }
  };

  const openDetalle = async (id: number) => {
    try {
      setCodigoCuponAdmin('');
      setDetailLoading(true);
      const detalle = await getPedidoVenta(id);
      // Intentar obtener pagos específicos del pedido (si el backend expone /pedidos-venta/:id/pagos)
      try {
        const pagos = await getPagosByPedido(id);
        if (Array.isArray(pagos)) detalle.pagos = pagos;
        else if (pagos && Array.isArray((pagos as any).data)) detalle.pagos = (pagos as any).data;
      } catch (e) {
        // Si falla (endpoint no disponible), continuar con lo que devolvió getPedidoVenta
      }
      // Calcular diagnóstico de pagos y marcar indicador en el detalle
      try {
        const pagosList = Array.isArray(detalle?.pagos) ? detalle.pagos : [];
        // calcular base del pedido
        const base = (() => {
          const t = detalle?.total ?? detalle?.monto ?? null;
          if (typeof t === 'number') return t;
          const tnum = Number(t);
          if (!Number.isNaN(tnum)) return tnum;
          if (Array.isArray(detalle?.productos) && detalle.productos.length > 0) {
            return detalle.productos.reduce((acc: number, it: any) => {
              if (typeof it.subtotal === 'number') return acc + it.subtotal;
              const price = typeof it.precio_venta === 'number' ? it.precio_venta : Number(it.precio_venta) || 0;
              const qty = typeof it.cantidad === 'number' ? it.cantidad : Number(it.cantidad) || 0;
              return acc + price * qty;
            }, 0);
          }
          return null;
        })();
        // sumar equivalencias / montos
        let sumEq = 0;
        let sumRaw = 0;
        const tasaVal = (() => {
          const t = detalle?.tasa_cambio_monto ?? detalle?.tasa ?? null;
          const n = typeof t === 'number' ? t : (t ? Number(String(t).replace(',', '.')) : null);
          return Number.isFinite(n) && n > 0 ? n : null;
        })();
        for (const pay of pagosList) {
          const eq = pay?.equivalencia ?? pay?.equivalente ?? null;
          const monto = Number(pay?.monto ?? pay?.amount ?? 0);
          sumRaw += monto;
          if (eq !== null && eq !== undefined && Number.isFinite(Number(eq))) {
            sumEq += Number(eq);
            continue;
          }
          const tpay = pay?.tasa_monto ?? pay?.tasa ?? pay?.tasa_cambio_monto ?? null;
          const tnum = typeof tpay === 'number' ? tpay : (tpay ? Number(String(tpay).replace(',', '.')) : null);
          const usedT = Number.isFinite(tnum) && tnum > 0 ? tnum : (tasaVal || NaN);
          if (Number.isFinite(monto) && Number.isFinite(usedT) && usedT !== 0) sumEq += monto / usedT;
        }
        const tol = 0.05;
        const computedPaid = (base === null) ? (pagosList.length > 0) : (Number.isFinite(sumEq) && Math.abs(sumEq - base) <= tol) || ((!tasaVal || Number.isNaN(Number(tasaVal))) && Number.isFinite(sumRaw) && Math.abs(sumRaw - base) <= tol);
        // attach for UI
        (detalle as any).__computedPaid = computedPaid;
        // debug log

        console.debug('detalle-pago-check', { id, base, tasaVal, sumEq, sumRaw, pagosCount: pagosList.length, computedPaid });
        setSelectedPedido(detalle);
        ensureAjustesFromPedido(detalle);
        // Cargar órdenes de producción detalladas asociadas a este pedido
        (async () => {
          try {
            let ordResp: any = null;
            try {
              ordResp = await apiFetch(`/ordenes-produccion/detailed?pedido_id=${encodeURIComponent(String(id))}`);
            } catch (errQuery: any) {
              // fallback: intentar listado general y luego filtrar por pedido
              try { ordResp = await apiFetch('/ordenes-produccion/detailed'); } catch (e) { ordResp = []; }
            }
            let ordList = Array.isArray(ordResp) ? ordResp : (ordResp?.data || []);
            ordList = ordList || [];
            // Asegurar traer detalles por id referenciados en las líneas del pedido
            try {
              const referencedIds = new Set<number>();
              if (Array.isArray(detalle?.productos)) {
                for (const it of detalle.productos) {
                  const cand = it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? null;
                  const asNum = Number(cand);
                  if (Number.isFinite(asNum) && asNum > 0) referencedIds.add(asNum);
                  if (Array.isArray(it?.ordenes)) {
                    for (const o of it.ordenes) {
                      const oid = Number(o?.id ?? o);
                      if (Number.isFinite(oid) && oid > 0) referencedIds.add(oid);
                    }
                  }
                }
              }
              const present = new Set<number>();
              for (const o of ordList) {
                const oid = Number(o?.orden?.id ?? o?.id ?? null);
                if (Number.isFinite(oid) && oid > 0) present.add(oid);
              }
              const missing = Array.from(referencedIds).filter((i) => !present.has(i));
              for (const mid of missing) {
                try {
                  const one = await getOrdenProduccionDetailed(mid);
                  if (one) {
                    if (Array.isArray(one)) ordList = ordList.concat(one);
                    else ordList.push(one);
                  }
                } catch (e) { console.debug(e); }
              }
            } catch (e) { console.debug(e); }
            setOrdenesDetailed(ordList || []);
            // Resolver nombres de materias primas referenciadas en las líneas/órdenes para mostrar nombres en el detalle
            try {
              const referencedMaterias = new Set<number>();
              if (Array.isArray(detalle?.productos)) {
                for (const it of detalle.productos) {
                  // componentes en la línea
                  if (Array.isArray(it?.componentes)) {
                    for (const c of it.componentes) {
                      const mid = Number(c?.materia_prima_id ?? c?.id ?? 0);
                      if (Number.isFinite(mid) && mid > 0) referencedMaterias.add(mid);
                    }
                  }
                  // componentes en órdenes referenciadas
                  const cand = it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? null;
                  const oid = Number(cand);
                  if (Number.isFinite(oid) && oid > 0) {
                    const od = ordList.find((o: any) => Number(o?.orden?.id ?? o?.id ?? 0) === oid) || ordenDetailsMap[oid];
                    const compList = Array.isArray(od?.componentes) ? od.componentes : (Array.isArray(od?.orden?.componentes) ? od.orden.componentes : []);
                    if (Array.isArray(compList)) {
                      for (const c of compList) {
                        const mid = Number(c?.materia_prima_id ?? c?.id ?? 0);
                        if (Number.isFinite(mid) && mid > 0) referencedMaterias.add(mid);
                      }
                    }
                  }
                }
              }
              const missing = Array.from(referencedMaterias).filter((id) => !materiasCostMap || !materiasCostMap[id]);
              if (missing.length > 0) {
                const fetched = await Promise.all(missing.map((id) => getProducto(id).catch(() => null)));
                const addMap: Record<number, any> = {};
                fetched.forEach((res: any, i: number) => {
                  const id = missing[i];
                  if (res) addMap[id] = { nombre: res.nombre ?? res.name ?? null };
                });
                if (Object.keys(addMap).length > 0) setMateriasCostMap((prev) => ({ ...(prev || {}), ...addMap }));
              }
            } catch (e) {
              console.debug('Error resolviendo nombres de materias en detalle', e);
            }
            // poblar mapa por id
            try {
              const mapUpdate: Record<number, any> = {};
              for (const o of ordList) {
                const oid = Number(o?.orden?.id ?? o?.id ?? null);
                if (Number.isFinite(oid) && oid > 0) mapUpdate[oid] = o;
              }
              if (Object.keys(mapUpdate).length > 0) setOrdenDetailsMap((prev) => ({ ...prev, ...mapUpdate }));
            } catch (e) { console.debug(e); }
          } catch (e) {
            console.debug('No se pudo cargar órdenes producción detailed', e);
            setOrdenesDetailed([]);
          }
        })();
        setShowPaymentsView(false);
      } catch (errInner) {
        // si algo falla en diagnóstico, continuar mostrando detalle
        setSelectedPedido(detalle);
        ensureAjustesFromPedido(detalle);
        setShowPaymentsView(Array.isArray(detalle?.pagos) && detalle.pagos.length > 0);
      }
      setIsDetailOpen(true);
    } catch (err) {
      console.error('Error cargando detalle de pedido', err);
      if (err instanceof Error && /401/.test(err.message)) {
        toast.error('No autorizado. Por favor inicia sesión.');
        navigate('/login', { replace: true });
      } else {
        toast.error('No se pudo cargar el detalle del pedido');
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetalle = () => {
    setIsDetailOpen(false);
    setSelectedPedido(null);
    setAjustesDraft([]);
    setAjustesDirty(false);
    setAjustesError(null);
    setCodigoCuponAdmin('');
  };

  // Abrir un pedido directo por su número (/pedidos?pedido=1426), p. ej. al tocar un pago en Finanzas → Pagos.
  // Después se quita de la dirección para que al cerrar no se vuelva a abrir.
  const [paramsUrl, setParamsUrl] = useSearchParams();
  useEffect(() => {
    const n = Number(paramsUrl.get('pedido'));
    if (!Number.isInteger(n) || n <= 0) return;
    // &ver=pagos (desde Comparar con Bancamiga): abre también "Ver pagos" para corregir
    const verPagos = paramsUrl.get('ver') === 'pagos';
    openDetalle(n).then(() => { if (verPagos) setTimeout(() => { setParteVentana('pago'); setShowPaymentsView(true); setTimeout(irAPagos, 400); }, 50); });
    const siguiente = new URLSearchParams(paramsUrl);
    siguiente.delete('pedido');
    siguiente.delete('ver');
    setParamsUrl(siguiente, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsUrl]);

  const handleAplicarCuponAdmin = async () => {
    if (!selectedPedido?.id || aplicandoCuponAdmin) return;
    const codigo = codigoCuponAdmin.trim().toUpperCase();
    if (!codigo) {
      toast.error('Escribe el código promocional');
      return;
    }
    setAplicandoCuponAdmin(true);
    try {
      const pedidoId = Number(selectedPedido.id);
      const result: any = await applyCouponToPedido(pedidoId, codigo);
      setPedidos((list: any) => Array.isArray(list) ? list.map((pedido: any) => pedido.id === pedidoId ? {
        ...pedido,
        cupon_codigo: result.cupon_codigo,
        descuento_cupon: result.descuento_cupon,
        descuento_mayor: 0,
        descuento_mayor_porcentaje: 0,
        total_base: result.total_base,
        total_descuentos: result.total_descuentos,
        total_recargos: result.total_recargos,
        total_final: result.total_final,
        total: result.total_final,
      } : pedido) : list);
      setCodigoCuponAdmin('');
      toast.success(`Cupón ${result.cupon_codigo} aplicado`);
      await openDetalle(pedidoId);
    } catch (err: any) {
      const message = parseApiError(err) || err?.message || 'No se pudo aplicar el cupón';
      toast.error(message);
    } finally {
      setAplicandoCuponAdmin(false);
    }
  };

  const handleQuitarCuponAdmin = async () => {
    if (!selectedPedido?.id || quitandoCuponAdmin) return;
    const codigo = String(selectedPedido.cupon_codigo || '').trim();
    if (!window.confirm(`¿Quitar el cupón ${codigo} de este pedido? Se liberará un uso y se recalculará el descuento al mayor.`)) return;
    setQuitandoCuponAdmin(true);
    try {
      const pedidoId = Number(selectedPedido.id);
      const result: any = await removeCouponFromPedido(pedidoId);
      setPedidos((list: any) => Array.isArray(list) ? list.map((pedido: any) => pedido.id === pedidoId ? {
        ...pedido,
        cupon_id: null,
        cupon_codigo: null,
        descuento_cupon: 0,
        descuento_mayor: result.descuento_mayor,
        descuento_mayor_porcentaje: result.descuento_mayor_porcentaje,
        descuento_mayor_quitado: false,
        total_base: result.total_base,
        total_descuentos: result.total_descuentos,
        total_recargos: result.total_recargos,
        total_final: result.total_final,
        total: result.total_final,
      } : pedido) : list);
      toast.success('Cupón quitado y uso liberado');
      await openDetalle(pedidoId);
    } catch (err: any) {
      const message = parseApiError(err) || err?.message || 'No se pudo quitar el cupón';
      toast.error(message);
    } finally {
      setQuitandoCuponAdmin(false);
    }
  };

  async function handleCompletarPedido() {
    // Abrir modal de pago para preguntar cómo paga el cliente
    if (!selectedPedido?.id) return;
    // Mostrar el formulario de pago embebido en el detalle del pedido
    setShowPaymentInline(true);
  }

  // "Completar sin registrar pago": pregunta si es regalía o queda por cobrar (components/PorCobrar.tsx)
  const [elegirSinPago, setElegirSinPago] = useState<null | ((tipo: TipoSinPago | null) => void)>(null);
  const preguntarSinPago = () => new Promise<TipoSinPago | null>((resolve) => {
    setElegirSinPago(() => (tipo: TipoSinPago | null) => {
      setElegirSinPago(null);
      resolve(tipo);
    });
  });

  // "Sin registrar pago" (cobrar primero): marca el pedido Por cobrar o Regalía; después se produce y se completa
  async function marcarSinPago() {
    if (!selectedPedido?.id) return;
    if (ajustesDirty) { toast.error('Guarda los ajustes primero'); return; }
    const tipo = await preguntarSinPago();
    if (!tipo) return;
    const id = Number(selectedPedido.id);
    setCompleting(true);
    try {
      await marcarPedidoPorCobrar(id, tipo === 'por_cobrar');
      const marca = { por_cobrar: tipo === 'por_cobrar', regalia: tipo === 'regalia' };
      setSelectedPedido((s: any) => (s && Number(s.id) === id ? { ...s, ...marca } : s));
      setPedidos((list) => (Array.isArray(list) ? list.map((p: any) => (Number(p.id) === id ? { ...p, ...marca } : p)) : list));
      setParteVentana('prod');
      toast.success(tipo === 'por_cobrar' ? 'Por cobrar: ya se puede producir' : 'Regalía: ya se puede producir');
    } catch (e) {
      toast.error(parseApiError(e) || 'No se pudo marcar el pedido');
    } finally {
      setCompleting(false);
    }
  }

  // "Completar pedido" (parte 2. Producción): termina las órdenes (ahí se descuenta la esencia) y completa el
  // pedido sin un pago nuevo. El servidor exige que esté pagado completo o marcado Por cobrar / Regalía.
  async function completarDesdeProduccion() {
    if (!selectedPedido?.id || completandoProduccion) return;
    if (ajustesDirty) { toast.error('Guarda los ajustes primero'); return; }
    const id = Number(selectedPedido.id);
    setCompletandoProduccion(true);
    try {
      const ares: any = await getAlmacenes();
      const lista = Array.isArray(ares) ? ares : (ares?.data || []);
      const venta = (lista || []).find((a: any) => a && a.es_materia_prima !== true && !String(a.tipo || '').toLowerCase().includes('materia'));
      if (!venta?.id) throw new Error('No se pudo determinar el almacén de venta');
      await completarPedidoAtomico(id, Number(venta.id));
      toast.success('Pedido completado');
      setPedidos((list) => (Array.isArray(list) ? list.map((p: any) => (Number(p.id) === id ? { ...p, estado: 'Completado' } : p)) : list));
      void refreshPagosMap();
      setIsDetailOpen(false);
    } catch (e) {
      toast.error(parseApiError(e) || (e instanceof Error ? e.message : 'No se pudo completar el pedido'), { duration: 12000 });
      await openDetalle(id);
    } finally {
      setCompletandoProduccion(false);
    }
  }

  async function completarSinPago() {
    if (!selectedPedido?.id) return;
    if (!selectedPedido?.id) return;
    if (ajustesDirty) {
      toast.error('Guarda los ajustes antes de completar el pedido');
      return;
    }
    // Primero la pregunta: si toca "Volver" no se produce ni se cambia nada
    const tipoSinPago = await preguntarSinPago();
    if (!tipoSinPago) return;

    // Intentar completar órdenes de producción existentes asociadas al pedido.
    // Esto cubre casos donde la orden existe pero está en estado 'Pendiente' en la BD.
    try {
      let ordResp: any = null;
      try {
        ordResp = await apiFetch(`/ordenes-produccion/detailed?pedido_id=${encodeURIComponent(String(selectedPedido.id))}`);
      } catch (e) {
        try { ordResp = await apiFetch(`/ordenes-produccion?pedido_id=${encodeURIComponent(String(selectedPedido.id))}`); } catch (e2) { ordResp = null; }
      }
      const ordList = Array.isArray(ordResp) ? ordResp : (ordResp?.data || []);
      if (Array.isArray(ordList) && ordList.length > 0) {
        for (const o of ordList) {
          const oid = Number(o?.orden?.id ?? o?.id ?? o?.orden_id ?? null);
          const estado = String(o?.orden?.estado ?? o?.estado ?? '').toLowerCase();
          // Las órdenes se guardan como "Completada": ya terminadas no se vuelven a completar
          const yaTerminada = ['completado', 'completada', 'finalizado', 'finalizada', 'terminado', 'terminada'].includes(estado);
          if (Number.isFinite(oid) && oid > 0 && !yaTerminada) {
            try {
              // Determinar almacen_venta_id: preferir el que trae la orden, luego el pedido, luego intentar resolver uno
              let almacenId: number | null = null;
              try {
                almacenId = Number(o?.orden?.almacen_venta_id ?? o?.almacen_venta_id ?? selectedPedido?.almacen_venta_id ?? selectedPedido?.almacen_id ?? null) || null;
              } catch (e) { almacenId = null; }
              if (!almacenId) {
                try {
                  const ares: any = await getAlmacenes();
                  const list = Array.isArray(ares) ? ares : (ares?.data || []);
                  const venta = (list || []).find((a: any) => {
                    if (!a) return false;
                    if (a.es_materia_prima === true) return false;
                    const tipo = String(a.tipo || '').toLowerCase();
                    if (!tipo) return true;
                    return !tipo.includes('materia') && !tipo.includes('materiaprima');
                  });
                  if (venta && venta.id) almacenId = Number(venta.id);
                } catch (e) { /* ignore */ }
              }

              if (!almacenId) {
                const msg = 'No se pudo determinar un almacén de venta para completar la orden';
                toast.error(msg);
                if (selectedPedido?.id) await openDetalle(selectedPedido.id);
                return;
              }

              await completarOrdenProduccion(oid, almacenId);
              toast.success(`Orden de producción ${oid} completada`);
            } catch (errOrd) {
              console.error('Error completando orden de producción', oid, errOrd);
              const message = parseApiError(errOrd) || `No se pudo completar la orden de producción ${oid}`;
              // Si ya estaba completada (por ejemplo desde Producción), no es un error: seguir con el pedido
              if (/ya est[aá] completada/i.test(message)) continue;
              toast.error(message);
              // Si no podemos completar una orden, refrescar detalle y abortar completar pedido
              if (selectedPedido?.id) await openDetalle(selectedPedido.id);
              return;
            }
          }
        }
        // refrescar detalle después de intentar completar las órdenes
        if (selectedPedido?.id) await openDetalle(selectedPedido.id);
      }

    } catch (e) {
      console.debug('No se pudieron obtener/completar órdenes de producción automáticamente', e);
    }

    // Crear órdenes faltantes para líneas que requieren producción pero no tienen orden creada
    try {
      const prods = Array.isArray(selectedPedido?.productos) ? selectedPedido.productos : (Array.isArray(selectedPedido?.lineas) ? selectedPedido.lineas : []);
      const missingLines = (prods || []).filter((it: any) => {
        const fid = Number(it?.formula_id ?? it?.formulaId ?? it?.formula?.id ?? 0) || 0;
        const created = (it?.produccion_creada === true) || Boolean(it?.orden_produccion_id ?? it?.orden_id ?? it?.ordenes_produccion_id ?? it?.ordenes);
        return fid && fid > 0 && !created;
      });

      if (missingLines.length > 0) {
        for (const line of missingLines) {
          try {
            // intentar crear orden asociada a la línea del pedido
            let createdResp: any = null;
            // determinar almacen_venta_id a usar en la creación (preferir linea -> pedido -> heurística)
            let createAlmacenId: number | null = null;
            try {
              createAlmacenId = Number(line?.almacen_id ?? line?.almacen_venta_id ?? line?.almacenVentaId ?? selectedPedido?.almacen_venta_id ?? selectedPedido?.almacen_id ?? null) || null;
            } catch (e) { createAlmacenId = null; }
            if (!createAlmacenId) {
              try {
                const ares: any = await getAlmacenes();
                const list = Array.isArray(ares) ? ares : (ares?.data || []);
                const venta = (list || []).find((a: any) => {
                  if (!a) return false;
                  if (a.es_materia_prima === true) return false;
                  const tipo = String(a.tipo || '').toLowerCase();
                  if (!tipo) return true;
                  return !tipo.includes('materia') && !tipo.includes('materiaprima');
                });
                if (venta && venta.id) createAlmacenId = Number(venta.id);
              } catch (e) { /* ignore */ }
            }

            if (selectedPedido?.id && line?.id) {
              try {
                createdResp = await apiFetch(`/pedidos-venta/${selectedPedido.id}/lineas/${line.id}/ordenes-produccion`, { method: 'POST' });
              } catch (eLine) {
                // fallback general
                try {
                  const payload: any = {
                    producto_terminado_id: Number(line?.producto_id ?? line?.producto?.id ?? line?.producto_terminado_id ?? 0) || undefined,
                    cantidad: Number(line?.cantidad ?? line?.qty ?? 0) || 0,
                    formula_id: Number(line?.formula_id ?? line?.formula?.id ?? 0) || undefined,
                    estado: 'Pendiente',
                    ...(createAlmacenId ? { almacen_venta_id: Number(createAlmacenId) } : {})
                  };
                  createdResp = await apiFetch('/ordenes-produccion', { method: 'POST', body: JSON.stringify(payload) });
                } catch (e2) {
                  throw e2 ?? eLine;
                }
              }
            } else {
              // crear orden general si no hay id de línea
              const payload: any = {
                producto_terminado_id: Number(line?.producto_id ?? line?.producto?.id ?? line?.producto_terminado_id ?? 0) || undefined,
                cantidad: Number(line?.cantidad ?? line?.qty ?? 0) || 0,
                formula_id: Number(line?.formula_id ?? line?.formula?.id ?? 0) || undefined,
                estado: 'Pendiente',
                ...(createAlmacenId ? { almacen_venta_id: Number(createAlmacenId) } : {})
              };
              createdResp = await apiFetch('/ordenes-produccion', { method: 'POST', body: JSON.stringify(payload) });
            }

            // update UI locally: mark line as having production created and set orden_id if returned
            try {
              const ordenId = Number(createdResp?.id ?? createdResp?.orden?.id ?? createdResp?.orden_id ?? null) || null;
              const updatedProductos = (selectedPedido.productos || []).map((p: any) => {
                const match = (p.id && line.id && Number(p.id) === Number(line.id)) || (p.producto_id && line.producto_id && Number(p.producto_id) === Number(line.producto_id) && Number(p.cantidad) === Number(line.cantidad));
                if (match) return { ...p, produccion_creada: true, orden_id: ordenId ?? p.orden_id ?? p.orden_produccion_id ?? null };
                return p;
              });
              setSelectedPedido((s: any) => s ? { ...s, productos: updatedProductos } : s);
              setPedidos((list) => (Array.isArray(list) ? list.map((pp: any) => (pp.id === selectedPedido.id ? { ...pp, productos: (selectedPedido.productos || []).map((p: any) => (p.id === line.id ? { ...p, produccion_creada: true, orden_id: Number(createdResp?.id ?? createdResp?.orden?.id ?? createdResp?.orden_id ?? null) || p.orden_id } : p)) } : pp)) : list));
              toast.success('Orden de producción creada para la línea');
            } catch (e) { console.debug('No se pudo marcar UI tras crear orden de línea', e); }
          } catch (errLineCreate) {
            console.error('Error creando orden para línea', line, errLineCreate);
            toast.error(parseApiError(errLineCreate) || 'No se pudo crear la orden de producción para una línea. Abortando.');
            // refrescar detalle y abortar completar pedido
            if (selectedPedido?.id) await openDetalle(selectedPedido.id);
            return;
          }
        }
        // refrescar detalle para obtener las órdenes creadas
        if (selectedPedido?.id) await openDetalle(selectedPedido.id);
      }
    } catch (e) {
      console.debug('Error creando órdenes faltantes automáticamente', e);
    }

    // Reconsultar órdenes asociadas al pedido y verificar que estén completadas
    try {
      let ordRespFinal: any = null;
      try {
        ordRespFinal = await apiFetch(`/ordenes-produccion/detailed?pedido_id=${encodeURIComponent(String(selectedPedido.id))}`);
      } catch (e) {
        try { ordRespFinal = await apiFetch(`/ordenes-produccion?pedido_id=${encodeURIComponent(String(selectedPedido.id))}`); } catch (e2) { ordRespFinal = null; }
      }
      const ordListFinal = Array.isArray(ordRespFinal) ? ordRespFinal : (ordRespFinal?.data || []);
      const pendingAfter = (ordListFinal || []).filter((o: any) => {
        const estado = String(o?.orden?.estado ?? o?.estado ?? '').toLowerCase();
        return !['completado', 'completada', 'finalizado', 'finalizada', 'terminado', 'terminada'].includes(estado);
      });
      // Comentado: originalmente abortábamos la finalización aquí si quedaban órdenes pendientes.
      // El usuario pidió permitir completar el pedido aunque queden órdenes pendientes, así que
      // solo registramos un warning y continuamos con la ejecución.
      if (pendingAfter.length > 0) {
        console.warn('Quedan órdenes de producción no completadas, pero se permitirá completar el pedido', pendingAfter);
        // opcional: abrir detalle para visibilidad (no bloqueante)
        try { if (selectedPedido?.id) await openDetalle(selectedPedido.id); } catch (e) { /* ignore */ }
        // NO retornamos: permitimos continuar y marcar el pedido como completado
      }
    } catch (e) {
      console.debug('No se pudo verificar estado final de órdenes, pero se permitirá continuar', e);
      // No abortamos la operación: permitimos intentar completar el pedido aun cuando no se pudo verificar
    }

    setCompleting(true);
    try {
      const resp = await completarPedidoVenta(selectedPedido.id);
      let porCobrar = false;
      if (tipoSinPago === 'por_cobrar') {
        try {
          await marcarPedidoPorCobrar(selectedPedido.id, true);
          porCobrar = true;
        } catch (errMarca) {
          toast.error('Se completó, pero no se pudo marcar "por cobrar". Ábrelo y toca "Cambiar a por cobrar".');
        }
      }
      const total_base = roundMoney(resp?.total_base ?? selectedPedido.total_base ?? selectedPedido.total ?? 0);
      const total_descuentos = roundMoney(resp?.total_descuentos ?? selectedPedido.total_descuentos ?? 0);
      const total_recargos = roundMoney(resp?.total_recargos ?? selectedPedido.total_recargos ?? 0);
      const total_final = roundMoney(resp?.total_final ?? resp?.total ?? selectedPedido.total_final ?? selectedPedido.total ?? 0);
      toast.success(porCobrar ? 'Pedido completado · queda por cobrar' : 'Pedido completado');
      const currentId = selectedPedido.id;
      setSelectedPedido((s: any) => {
        if (!s || s.id !== currentId) return s;
        return {
          ...s,
          estado: 'Completado',
          por_cobrar: porCobrar,
          ajustes: Array.isArray(resp?.ajustes) ? resp.ajustes : s.ajustes,
          total_base,
          total_descuentos,
          total_recargos,
          total_final,
          total: total_final,
        };
      });
      setPedidos((list) =>
        list.map((p) => {
          if (p.id !== currentId) return p;
          return {
            ...p,
            estado: 'Completado',
            ajustes: Array.isArray(resp?.ajustes) ? resp.ajustes : p.ajustes,
            total_base,
            total_descuentos,
            total_recargos,
            total_final,
            total: total_final,
          };
        })
      );
      if (Array.isArray(resp?.ajustes)) {
        ensureAjustesFromPedido({ ajustes: resp.ajustes });
      }
      setShowPaymentInline(false);
      setIsDetailOpen(false);
    } catch (err) {
      console.error('Error completando pedido', err);
      const message = parseApiError(err) || 'No se pudo completar el pedido';
      toast.error(message);
    } finally {
      setCompleting(false);
    }
  }

  async function handleCancelarPedido() {
    if (!selectedPedido?.id) return;
    const ok = window.confirm('¿Seguro que deseas CANCELAR este pedido? Esta acción marcará el pedido como cancelado.');
    if (!ok) return;
    setCanceling(true);
    try {
      const resp = await cancelarPedidoVenta(selectedPedido.id);
      toast.success('Pedido cancelado');
      setSelectedPedido((s: any) => s ? { ...s, estado: 'Cancelado' } : s);
      setPedidos((list) => list.map((p) => (p.id === selectedPedido.id ? { ...p, estado: 'Cancelado' } : p)));
      setIsDetailOpen(false);
    } catch (err) {
      console.error('Error cancelando pedido', err);
      if (err instanceof Error && /401/.test(err.message)) {
        toast.error('No autorizado. Por favor inicia sesión.');
        navigate('/login', { replace: true });
      } else {
        const message = parseApiError(err) || 'No se pudo cancelar el pedido';
        toast.error(message);
      }
    } finally {
      setCanceling(false);
    }
  }

  // Activar de nuevo un pedido cancelado: vuelve a Pendiente (el servidor deshace lo que hizo cancelar)
  async function handleActivarPedido() {
    if (!selectedPedido?.id) return;
    const ok = window.confirm('¿Seguro que deseas ACTIVAR de nuevo este pedido? Volverá a quedar Pendiente.');
    if (!ok) return;
    setCanceling(true);
    try {
      const resp: any = await reactivarPedidoVenta(selectedPedido.id);
      toast.success('Pedido activado: ahora está Pendiente');
      (resp?.avisos || []).forEach((a: string) => toast.warning(a));
      setPedidos((list) => list.map((p) => (p.id === selectedPedido.id ? { ...p, estado: 'Pendiente' } : p)));
      // Recargar el pedido: puede cambiar la tasa y el cupón
      await openDetalle(selectedPedido.id);
    } catch (err) {
      console.error('Error activando pedido', err);
      if (err instanceof Error && /401/.test(err.message)) {
        toast.error('No autorizado. Por favor inicia sesión.');
        navigate('/login', { replace: true });
      } else {
        toast.error(parseApiError(err) || 'No se pudo activar el pedido');
      }
    } finally {
      setCanceling(false);
    }
  }

  // units: cuántas unidades quitar; 'all' (o todas las de la línea) elimina la línea completa
  async function handleDeleteLineConfirmed(units: number | 'all' = 'all') {
    if (!selectedPedido?.id || !deleteLine?.id) return;
    const lineQuantity = Number(deleteLine?.cantidad) || 1;
    const unitsToRemove = units === 'all' ? lineQuantity : units;
    if (!Number.isInteger(unitsToRemove) || unitsToRemove < 1 || unitsToRemove > lineQuantity) {
      toast.error(`Indica cuántas unidades quitar (entre 1 y ${lineQuantity})`);
      return;
    }
    const removesWholeLine = unitsToRemove >= lineQuantity;
    // Guard client-side: should not happen if button was disabled
    const hasOrder = Boolean(deleteLine?.orden_produccion_id ?? deleteLine?.orden_id ?? deleteLine?.ordenes_produccion_id ?? deleteLine?.produccion_id ?? deleteLine?.produccionId);
    const createdFlag = (deleteLine?.produccion_creada === true);
    if (hasOrder || createdFlag) {
      toast.error('No se puede eliminar: línea con orden de producción asociada');
      setDeleteModalOpen(false);
      return;
    }
    setDeleteSubmitting(true);
    try {
      const endpoint = `/pedidos-venta/${selectedPedido.id}/lineas/${deleteLine.id}${removesWholeLine ? '' : `?cantidad=${unitsToRemove}`}`;
      const resp = await apiFetch(endpoint, { method: 'DELETE' });
      // El backend devuelve el pedido actualizado en caso de éxito
      if (resp) {
        try {
          // si resp parece ser el pedido actualizado
          const updated = { ...resp, cliente_historial: resp.cliente_historial ?? selectedPedido.cliente_historial };
          setSelectedPedido(updated);
          // actualizar listado de pedidos también
          setPedidos((list) => (Array.isArray(list) ? list.map((p: any) => (p.id === updated.id ? updated : p)) : list));
        } catch (e) {
          // fallback: recargar detalle
          await openDetalle(selectedPedido.id);
        }
      } else {
        await openDetalle(selectedPedido.id);
      }
      toast.success(removesWholeLine ? 'Línea eliminada' : `${unitsToRemove} ${unitsToRemove === 1 ? 'unidad quitada' : 'unidades quitadas'}`);
      setDeleteModalOpen(false);
      setDeleteLine(null);
    } catch (err: any) {
      console.error('Error eliminando línea', err);
      const raw = String(err?.message || err || '').toLowerCase();
      if (raw.includes('401') || raw.includes('token') || raw.includes('no autorizado') || raw.includes('unauthorized')) {
        toast.error('No autorizado. Por favor inicia sesión.');
        navigate('/login', { replace: true });
        return;
      }
      // si el backend indica que no se puede borrar por orden asociada
      if (raw.includes('orden') && (raw.includes('asociada') || raw.includes('already') || raw.includes('cannot'))) {
        toast.error(parseApiError(err) || 'No se puede eliminar: línea con orden de producción asociada');
        // refrescar estado del pedido en caso de cambio de concurrencia
        try { await openDetalle(selectedPedido.id); } catch (e) { /* ignore */ }
        return;
      }
      if (raw.includes('404') || raw.includes('no encontrada') || raw.includes('not found')) {
        toast.error('Línea o pedido no encontrado. Refrescando vista.');
        try { await openDetalle(selectedPedido.id); } catch (e) { /* ignore */ }
        return;
      }
      const friendly = parseApiError(err) || (err?.message ?? 'Error eliminando la línea');
      toast.error(friendly);
    } finally {
      setDeleteSubmitting(false);
    }
  }

  return (
    <Layout>
      <div className="space-y-5 p-4 lg:p-6">
        <div className="relative">
          <div className="relative flex flex-col md:flex-row justify-between gap-4 items-start md:items-center">
            <div>
              <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[#a8874a]">Gestión de ventas</p>
              <h1 className="font-bell-mt text-[30px] font-normal leading-tight text-foreground">Pedidos</h1>
              <p className="mt-1 text-sm text-muted-foreground">Consulta y administra los pedidos recibidos</p>
            </div>
            <form onSubmit={handleSearch} className="relative w-full md:w-96">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Buscar por nombre, cédula o teléfono..."
                  className="w-full rounded-xl border border-input bg-card py-2.5 pl-10 pr-11 text-sm outline-none transition placeholder:text-muted-foreground focus:border-foreground"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <button
                  type="submit"
                  aria-label="Buscar pedidos"
                  disabled={isSearching}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-foreground transition hover:bg-muted disabled:opacity-50"
                >
                  {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Filtros rápidos por estado — scroll horizontal en móvil */}
        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
          <div className="flex gap-2 w-fit min-w-max">
            <button
              className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors duration-150 min-h-[36px] ${selectedStatus === '' ? 'border-foreground bg-foreground text-white font-medium' : 'border-input bg-card text-foreground hover:border-foreground/40'}`}
              onClick={() => cambiarPestana('')}
            >
              Todos <span className="text-xs opacity-60">{chipStats.todos}</span>
            </button>
            {allStatuses.map((s) => (
              <button
                key={s}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors duration-150 min-h-[36px] ${selectedStatus === s ? (s === 'Por producir' ? 'border-[#1f4f86] bg-[#1f4f86] text-white font-medium' : 'border-foreground bg-foreground text-white font-medium') : (s === 'Por producir' ? 'border-[#bcd3ef] bg-card text-foreground hover:border-[#1f4f86]/60' : 'border-input bg-card text-foreground hover:border-foreground/40')}`}
                onClick={() => cambiarPestana(selectedStatus === s ? '' : s)}
                title={s === 'Por cobrar' ? 'Pendientes sin pago o con pago parcial' : s === 'Por producir' ? 'Pendientes pagados, o marcados Por cobrar / Regalía' : undefined}
              >
                {selectedStatus !== s && <span className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${statusDotClass(s)}`} />}
                {s} <span className="text-xs opacity-60">{countFor(s)}</span>
              </button>
            ))}
            <button
              className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors duration-150 min-h-[36px] ${conCupon ? 'border-foreground bg-foreground text-white font-medium' : 'border-input bg-card text-foreground hover:border-foreground/40'}`}
              onClick={() => { setConCupon((prev) => !prev); setPage(1); }}
              title="Mostrar solo pedidos con cupón aplicado"
            >
              <TicketPercent className="w-3.5 h-3.5" />
              Con cupón <span className="text-xs opacity-60">{cuponesTotales.pedidos}</span>
            </button>
          </div>
        </div>

        {/* La barra "Descuentos por cupón" se quitó (pedido del dueño 2026-11-22): está en Marketing → Cupones y en Cómo vamos */}
        {loading ? (
          <TableSkeleton columns={9} rows={10} />
        ) : (
          <>
            {/* ── Móvil: tarjetas ── */}
            <div className="flex flex-col gap-3 sm:hidden">
              {sortPedidosByDateDesc(visiblePedidos).map((p: any) => {
                const totalParts = fmtTotalParts(p);
                const estado = fmtEstado(p);
                return (
                  <Card key={p.id || JSON.stringify(p)} className="overflow-hidden">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold truncate">{fmtCliente(p)}</p>
                          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">{fmtFecha(p)}</p>
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground shrink-0">#{p.id ?? '-'}</span>
                      </div>
                      <div className="mt-2 flex items-center gap-2 flex-wrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-[3px] rounded-full text-[11.5px] font-medium ${statusBadgeClass(estado)}`}>
                          <span className={`inline-block w-[5px] h-[5px] rounded-full flex-shrink-0 ${statusDotClass(estado)}`} />
                          {estado}
                        </span>
                        {estado.toLowerCase() === 'completado' && (
                          isPedidoPaid(p) ? (
                            <span className="inline-flex items-center px-1.5 py-[2px] rounded-full text-[10px] font-medium bg-green-100 text-green-700 border border-green-200">Pagado</span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-[2px] rounded-full text-[10px] font-medium bg-red-50 text-red-600 border border-red-200">Sin pago</span>
                          )
                        )}
                        <EtiquetaCobro pedido={p} />
                        <EntregaBadge pedido={p} />
                        <MarcaSet productos={p.productos} />
                        {Array.isArray(p.productos) && p.productos.length > 0
                          ? <ResumenTamanos lineas={p.productos} />
                          : <span className="text-xs text-muted-foreground">{fmtProductosCount(p)} prod.</span>}
                        {fmtCupon(p) && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-[2px] text-[10.5px] font-medium text-amber-800">
                            <TicketPercent className="w-3 h-3" />
                            {fmtCupon(p)}
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold tabular-nums">{totalParts.usd}</p>
                          {totalParts.bs && <p className="text-[11px] text-muted-foreground tabular-nums">{totalParts.bs}</p>}
                        </div>
                        <Button size="sm" variant="outline" className="h-10 px-4 gap-1.5" onClick={() => openDetalle(p.id)}>
                          <Eye className="w-3.5 h-3.5" /> Ver
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              {visiblePedidos.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">No hay pedidos para mostrar.</p>
              )}
            </div>

            {/* ── Desktop: tabla ── */}
            <Card className="hidden sm:block overflow-hidden rounded-2xl border-gray-200 shadow-sm">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent border-b border-gray-100 bg-gray-50/70">
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3 pl-6 tabletv:pl-3 w-16">ID</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Cliente</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Fecha</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Estado</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Entrega</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3">Perfumes</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3 text-right tabletv:hidden">Tasa</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3 text-right">Total</TableHead>
                      <TableHead className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground py-3 text-center w-12"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sortPedidosByDateDesc(visiblePedidos).map((p: any) => {
                      const totalParts = fmtTotalParts(p);
                      const estado = fmtEstado(p);
                      return (
                        <TableRow key={p.id || JSON.stringify(p)} className={`${getRowClasses(p)} transition-colors hover:bg-muted/60`}>
                          <TableCell className="text-xs tabular-nums text-muted-foreground pl-6 tabletv:pl-3">#{p.id ?? '-'}</TableCell>
                          <TableCell className="font-medium text-sm">{fmtCliente(p)}</TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">{fmtFecha(p)}</TableCell>
                          <TableCell>
                            {/* Con la etiqueta de cobro van una debajo de la otra (la tabla cabe en la tablet) */}
                            <div className={p?.detalle_cobro && estado.toLowerCase() === 'pendiente' ? 'flex flex-col items-start gap-1' : 'inline-flex items-center gap-1.5'}>
                              <span className={`inline-flex items-center gap-1 px-2 py-[3px] rounded-full text-[11.5px] font-medium ${statusBadgeClass(estado)}`}>
                                <span className={`inline-block w-[5px] h-[5px] rounded-full flex-shrink-0 ${statusDotClass(estado)}`} />
                                {estado}
                              </span>
                              {estado.toLowerCase() === 'completado' && (
                                isPedidoPaid(p) ? (
                                  <span className="inline-flex items-center px-1.5 py-[2px] rounded-full text-[10px] font-medium bg-green-100 text-green-700 border border-green-200">Pagado</span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-[2px] rounded-full text-[10px] font-medium bg-red-50 text-red-600 border border-red-200">Sin pago</span>
                                )
                              )}
                              <EtiquetaCobro pedido={p} />
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1">
                              {entregaInfo(p) ? <EntregaBadge pedido={p} /> : <span className="text-xs text-muted-foreground">—</span>}
                              <MarcaSet productos={p.productos} />
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[220px]">
                            {Array.isArray(p.productos) && p.productos.length > 0
                              ? <ResumenTamanos lineas={p.productos} />
                              : <span className="text-sm tabular-nums">{fmtProductosCount(p)}</span>}
                          </TableCell>
                          <TableCell className="text-xs tabular-nums text-muted-foreground text-right tabletv:hidden">{fmtTasa(p) ? fmtTasa(p)!.toFixed(2) : '—'}</TableCell>
                          <TableCell className="text-right">
                            <div className="text-sm font-medium tabular-nums">{totalParts.usd}</div>
                            {totalParts.bs && <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5">{totalParts.bs}</div>}
                            {fmtCupon(p) && (
                              <div className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-[1px] text-[10.5px] font-medium text-amber-800">
                                <TicketPercent className="w-3 h-3" />
                                {fmtCupon(p)}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 rounded-md text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); openDetalle(p.id); }}>
                              <Eye className="w-[15px] h-[15px]" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        )}

        {/* Pagination Controls */}
        <div className="flex items-center justify-between mt-4 gap-2">
          <div className="text-xs text-muted-foreground hidden sm:block">
            Página {page} de {totalPages} ({totalOrders} pedidos)
          </div>
          <div className="text-xs text-muted-foreground sm:hidden">
            {page}/{totalPages}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1 || loading}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            {/* Page Numbers — ocultar en móvil, mostrar en sm+ */}
            <div className="hidden sm:flex items-center gap-1">
              {(() => {
                const items = [];
                const maxVisible = 5;
                let start = Math.max(1, page - 2);
                let end = Math.min(totalPages, start + maxVisible - 1);
                if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);

                if (start > 1) {
                  items.push(<Button key={1} variant="outline" size="sm" className="w-8 h-8 p-0" onClick={() => setPage(1)}>1</Button>);
                  if (start > 2) items.push(<span key="d1" className="px-1 text-muted-foreground">...</span>);
                }

                for (let i = start; i <= end; i++) {
                  items.push(
                    <Button key={i} variant={i === page ? 'default' : 'outline'} size="sm" className="w-8 h-8 p-0" onClick={() => setPage(i)}>{i}</Button>
                  );
                }

                if (end < totalPages) {
                  if (end < totalPages - 1) items.push(<span key="d2" className="px-1 text-muted-foreground">...</span>);
                  items.push(<Button key={totalPages} variant="outline" size="sm" className="w-8 h-8 p-0" onClick={() => setPage(totalPages)}>{totalPages}</Button>);
                }
                return items;
              })()}
            </div>

            <Button
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages || loading}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>



        {/* Detalle del pedido en modal */}
        <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
          {/* En teléfonos (menos de 640 px) todo el detalle se desliza junto y solo los botones quedan fijos abajo;
              antes los datos de arriba y los botones tapaban los productos. Desde sm (PC) queda como siempre.
              Tablet (tablet:): igual que el teléfono (y el teléfono acostado, bajo:); con datos y botones fijos a los productos les quedaba muy poco espacio.
              Desde 1024 px (PC y tablet acostada) el ancho va fijo (lg:w); con ancho automático se encogía y "Editar" se montaba sobre el cupón.
              En Registrar pago la entrega y el cupón se esconden (tablet:hidden) para dejarle el espacio al pago.
              PC grande (desde 1280 px): la ventana usa casi todo el ancho, hasta 1440 px (pedido del dueño).
              PC y tablet: la altura es la del contenido (con pocos productos queda más baja), con el mismo tope de antes. */}
          <DialogContent className={`max-w-6xl xl:max-w-[1440px] h-[100dvh] sm:h-auto sm:max-h-[90vh] xl:max-h-[94vh] tablet:h-auto tablet:max-h-[96dvh] w-full sm:w-auto lg:w-[calc(100vw-64px)] tabletv:w-[calc(100vw-24px)] flex flex-col p-0 gap-0 bg-[#fcfbfa] shadow-2xl overflow-y-auto overscroll-contain sm:overflow-hidden tablet:overflow-y-auto bajo:overflow-y-auto rounded-none sm:rounded-2xl transition-all duration-200`}>
            <DialogHeader className="p-5 text-left tableth:px-5 tableth:py-3 border-b border-border shrink-0 bg-card z-10 space-y-2 tableth:space-y-1.5">
              <DialogTitle className="font-bell-mt text-[26px] font-normal tracking-normal text-foreground flex items-center gap-2.5">
                <span>Pedido #{selectedPedido?.id ?? ''}</span>
                {selectedPedido && (
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-[3px] font-sans text-[11.5px] font-medium pointer-events-none ${statusBadgeClass(String(selectedPedido.estado || ''))}`}>
                    <span className={`inline-block h-[5px] w-[5px] rounded-full ${statusDotClass(String(selectedPedido.estado || ''))}`} />
                    {etiquetaEstado}
                  </span>
                )}
                {selectedPedido && [...(selectedPedido.pagos || []), ...(pagosMap[Number(selectedPedido.id)] || [])].some((p: any) => p?.cashea_parte) && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#ddd2f3] bg-[#f1ecfb] px-2 py-[3px] font-sans text-[11.5px] font-bold text-[#5b3fa0] pointer-events-none">
                    <span className="inline-block h-[6px] w-[6px] rounded-full bg-[#7b5cd6]" />Cashea
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="text-sm text-gray-500 mt-1">
                {selectedPedido ? (
                  <div className="flex flex-wrap gap-2 items-center text-gray-600">
                    <span className="flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
                      <span className="flex items-center gap-1"><User className="w-3.5 h-3.5 text-muted-foreground" /> {selectedPedido.nombre_cliente || selectedPedido.cliente_nombre || 'Anónimo'}</span>
                      <ClienteHistorialBadge historial={selectedPedido.cliente_historial} />
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1"><FileText className="w-3.5 h-3.5 text-gray-400" /> {selectedPedido.cedula || selectedPedido.cliente_cedula || '-'}</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1"><Phone className="w-3.5 h-3.5 text-gray-400" /> {selectedPedido.telefono || selectedPedido.cliente_telefono || '-'}</span>
                    <span className="rounded-full border border-border bg-card px-2.5 py-1">Tasa: {(fmtTasa(selectedPedido) || 0).toFixed(4)}</span>
                    <MarcaSet productos={selectedPedido.productos} className="px-2.5 py-1 text-xs" />
                    {(esCompletadoSel || (marcadoSinPago && !esCanceladoSel)) && !tienePagos && (
                      <MarcaSinPago
                        pedidoId={Number(selectedPedido.id)}
                        porCobrar={selectedPedido.por_cobrar === true}
                        onCambio={(v) => setSelectedPedido((s: any) => (s && s.id === selectedPedido.id ? { ...s, por_cobrar: v, regalia: !v } : s))}
                      />
                    )}
                    {[...(selectedPedido.pagos || []), ...(pagosMap[Number(selectedPedido.id)] || [])].some((p: any) => p?.cashea_parte) && <CasheaDelPedido pedidoId={Number(selectedPedido.id)} />}
                  </div>
                ) : (
                  <span>Cargando...</span>
                )}
              </DialogDescription>
              {/* Desde 1280 px: entrega | código promocional | descuento al mayor en una fila; entre 1024 y 1279 la entrega
                  arriba y los otros dos al lado; en teléfono uno debajo del otro. En Producción solo va la entrega. */}
              <div className={`grid grid-cols-1 items-stretch gap-3 pt-1 ${showPaymentInline ? 'tablet:hidden' : ''} ${!enPago ? '' : mayorDetalle ? 'lg:grid-cols-2 lg:[&>*:first-child]:col-span-2 xl:grid-cols-[minmax(0,1fr)_330px_300px] xl:[&>*:first-child]:col-span-1' : 'lg:grid-cols-[minmax(0,1fr)_340px]'}`}>
              {selectedPedido && !selectedPedido.tipo_entrega && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed px-3 py-2 text-sm text-muted-foreground">
                  <span>Este pedido no tiene método de entrega.</span>
                  <Button size="sm" variant="outline" className="ml-auto h-8 bg-white" onClick={() => setEditandoEntrega(true)}>
                    <Pencil className="mr-1.5 h-3.5 w-3.5" /> Agregar entrega
                  </Button>
                </div>
              )}
              {selectedPedido?.tipo_entrega && (
                <div className={`w-full max-w-full rounded-xl border px-3 py-2 text-xs ${entregaInfo(selectedPedido)?.cajaClase ?? ''}`}>
                  <div className="mb-1 flex items-center gap-2">
                    <span className="hidden whitespace-nowrap text-[9px] font-bold uppercase tracking-wider text-muted-foreground [@media(min-width:421px)]:inline">Método de entrega</span>
                    <EntregaBadge pedido={selectedPedido} className="text-xs" />
                    {['envio_nacional', 'delivery'].includes(String(selectedPedido.tipo_entrega)) && (
                      <button type="button" className="ml-auto inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-foreground underline decoration-[#a8874a] underline-offset-[3px] outline-none focus-visible:decoration-2" onClick={() => void copiarDatosEnvio()}>
                        <ClipboardCopy className="h-3 w-3" /> Copiar
                      </button>
                    )}
                    <button type="button" className={`${['envio_nacional', 'delivery'].includes(String(selectedPedido.tipo_entrega)) ? 'ml-3' : 'ml-auto'} inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-foreground underline decoration-[#a8874a] underline-offset-[3px] outline-none focus-visible:decoration-2`} onClick={() => setEditandoEntrega(true)}>
                      <Pencil className="h-3 w-3" /> Editar
                    </button>
                  </div>
                  {(() => {
                    const details = selectedPedido.datos_entrega || {};
                    const type = String(selectedPedido.tipo_entrega);
                    const locationLink = details.ubicacion_link
                      || (details.ubicacion_latitud != null && details.ubicacion_longitud != null
                        ? `https://www.google.com/maps/search/?api=1&query=${details.ubicacion_latitud},${details.ubicacion_longitud}`
                        : null);
                    return (
                      <>
                        {type === 'tienda' && (
                          <>
                            <p className="font-semibold leading-tight">{details.sucursal_nombre || 'Sucursal'}</p>
                            {details.sucursal_direccion && <DireccionResumen direccion={details.sucursal_direccion} />}
                          </>
                        )}
                        {type === 'envio_nacional' && (
                          <>
                            {details.estado && <p className="font-semibold">Destino: {details.ciudad ? `${details.ciudad}, ` : ""}{details.estado}</p>}
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span>Empresa de envío: {details.transportista === 'OTRA' ? details.transportista_otro || 'Otra' : details.transportista || 'MRW'}</span>
                              {(details.agencia_codigo || details.agencia_mrw_codigo) && (
                                <>
                                  <span aria-hidden="true" className="text-current/50">·</span>
                                  <span>Código de agencia: {details.agencia_codigo || details.agencia_mrw_codigo}</span>
                                </>
                              )}
                            </div>
                            <div>Dirección: <DireccionResumen direccion={details.agencia_direccion || details.agencia_mrw_direccion || '-'} /></div>
                          </>
                        )}
                        {type === 'delivery' && locationLink && (
                          <a className="mt-1 inline-block underline" href={locationLink} target="_blank" rel="noreferrer">
                            Ver ubicación de delivery en Google Maps
                          </a>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
              <EditarEntregaDialog
                pedido={selectedPedido}
                abierto={editandoEntrega && Boolean(selectedPedido)}
                onCerrar={() => setEditandoEntrega(false)}
                onGuardado={entregaGuardada}
              />
              {enPago && cuponDetalle && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <TicketPercent className="w-4 h-4 shrink-0" />
                  <span className="font-medium">Cupón {cuponDetalle.codigo} aplicado</span>
                  {cuponDetalle.pct && <span>· {cuponDetalle.pct} de descuento</span>}
                  <span>· -{cuponDetalle.descuento.toFixed(2)}</span>
                  {cuponDetalle.colaborador && <span>· {cuponDetalle.colaborador}</span>}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="ml-auto h-8 bg-white text-amber-900 hover:bg-amber-100"
                    onClick={() => void handleQuitarCuponAdmin()}
                    disabled={quitandoCuponAdmin || (selectedPedido.pagos || []).length > 0 || ['completado', 'cancelado'].includes(String(selectedPedido.estado || '').toLowerCase())}
                  >
                    {quitandoCuponAdmin ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    {quitandoCuponAdmin ? 'Quitando...' : 'Quitar cupón'}
                  </Button>
                </div>
              )}
              {enPago && selectedPedido && !cuponDetalle && !selectedPedido.cupon_codigo && (
                <div className="flex w-full max-w-full flex-col gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-left sm:flex-row sm:items-start">
                  <div className="w-full min-w-0 sm:flex-1">
                    <label htmlFor="cupon-admin-pedido" className="mb-1 block text-[12px] font-semibold text-foreground">Código promocional</label>
                    <input
                      id="cupon-admin-pedido"
                      value={codigoCuponAdmin}
                      onChange={(event) => setCodigoCuponAdmin(event.target.value.toUpperCase())}
                      onKeyDown={(event) => { if (event.key === 'Enter') void handleAplicarCuponAdmin(); }}
                      placeholder="Ej. MIRRA10"
                      maxLength={64}
                      disabled={aplicandoCuponAdmin || (selectedPedido.pagos || []).length > 0 || ['completado', 'cancelado'].includes(String(selectedPedido.estado || '').toLowerCase())}
                      className="h-9 w-full rounded-[10px] border border-input bg-background px-3 text-xs font-semibold uppercase outline-none focus:border-foreground"
                    />
                    {(selectedPedido.pagos || []).length > 0 && <p className="mt-1 text-xs text-amber-800">No se puede aplicar un cupón después de registrar un pago.</p>}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAplicarCuponAdmin()}
                    disabled={aplicandoCuponAdmin || !codigoCuponAdmin.trim() || (selectedPedido.pagos || []).length > 0 || ['completado', 'cancelado'].includes(String(selectedPedido.estado || '').toLowerCase())}
                    className="mt-0 h-9 shrink-0 rounded-[10px] px-3 text-[12px] sm:mt-[22px]"
                  >
                    {aplicandoCuponAdmin ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <TicketPercent className="mr-1.5 h-3.5 w-3.5" />}
                    {aplicandoCuponAdmin ? 'Aplicando...' : 'Aplicar cupón'}
                  </Button>
                </div>
              )}
              {enPago && mayorDetalle && (
                <div className={`flex flex-col justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm ${mayorDetalle.quitado ? 'border-gray-200 bg-gray-50 text-gray-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                  <div className="flex items-center gap-2 font-medium">
                    <TicketPercent className="w-4 h-4 shrink-0" />
                    <span>{mayorDetalle.quitado ? 'Descuento al mayor quitado' : 'Descuento al mayor aplicado'}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span>{mayorDetalle.quitado ? `${mayorDetalle.pct ? `${mayorDetalle.pct} · ` : ''}el total sube` : [mayorDetalle.pct, `-${mayorDetalle.descuento.toFixed(2)}`].filter(Boolean).join(' · ')}</span>
                    {!esCompletadoSel && !tienePagos && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="ml-auto h-8 bg-white"
                        disabled={cambiandoMayor}
                        onClick={() => void cambiarDescuentoMayor(mayorDetalle.quitado)}
                      >
                        {cambiandoMayor ? 'Guardando...' : mayorDetalle.quitado ? 'Volver a aplicar' : 'Quitar (Cashea)'}
                      </Button>
                    )}
                  </div>
                </div>
              )}
              </div>
            </DialogHeader>

            <div id="modal-scroll-container" className={`flex-none sm:flex-1 sm:overflow-y-auto tablet:flex-none tablet:overflow-visible bajo:flex-none bajo:overflow-visible p-4 sm:p-6 bg-[#f8f6f4] space-y-5 sm:min-h-0 ${showPaymentInline ? 'hidden' : ''}`}>
              {detailLoading ? (
                <div className="flex items-center justify-center py-20 text-gray-400">
                  <Loader2 className="w-8 h-8 animate-spin mr-2" />
                  <span>Cargando detalle...</span>
                </div>
              ) : selectedPedido ? (
                <div className={`space-y-5 ${showPaymentInline ? 'hidden' : ''}`}>
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    {esCanceladoSel ? <div /> : (
                      <div className="flex w-full sm:w-auto rounded-full border border-border bg-muted p-[3px]" role="tablist" aria-label="Partes del pedido">
                        {([
                          ['pago', `1. Pago${pagadoCompleto || marcadoSinPago ? ' ✓' : ''}`],
                          ['prod', `2. Producción${esCompletadoSel ? ' ✓' : !puedeProducir ? ' 🔒' : ''}`],
                        ] as const).map(([p, t]) => (
                          <button key={p} type="button" role="tab" aria-selected={parteVentana === p} onClick={() => setParteVentana(p)}
                            className={`flex-1 sm:flex-none whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${parteVentana === p ? 'bg-foreground text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                            {t}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void copiarPedidoParaWhatsApp()}
                        disabled={ajustesDirty || detailLoading}
                        title={ajustesDirty ? 'Guarda los descuentos o recargos antes de copiar' : 'Copiar mensaje de confirmación para WhatsApp'}
                      >
                        <ClipboardCopy className="mr-2 h-4 w-4" />
                        Copiar pedido
                      </Button>
                      {enPago && puedeCambiarPerfumes && <Button size="sm" variant="outline" onClick={async () => { await loadProductosOptions(); setAddProductId(null); setAddPresentacionId(null); setAddPrecio(null); setAddCantidad(1); setProductSearchTerm(''); setShowProductDropdown(false); setAddModalOpen(true); }}>Agregar producto</Button>}
                    </div>
                  </div>
                  {pagoDeMas > 0 && !esCanceladoSel && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                      <b>Pagó ${pagoDeMas.toFixed(2)} de más:</b> devuelve la diferencia o corrige el pago.
                    </div>
                  )}
                  {enPago && tienePagos && !pagadoCompleto && !esCanceladoSel && !esCompletadoSel && cuentaPago.total > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                      <b>Falta cobrar ${roundMoney(cuentaPago.total - cuentaPago.pagado).toFixed(2)}</b> (el total cambió o el pago fue parcial): toca <b>Registrar pago</b> para cobrar la diferencia.
                    </div>
                  )}
                  {!enPago && !puedeProducir && !esCompletadoSel && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                      <b>Primero se registra el pago</b> en la parte <b>1. Pago</b> (o se marca Por cobrar / Regalía). Después se puede producir.
                    </div>
                  )}
                  <div className="overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">
                    <table className="w-full table-auto text-sm">
                      <thead className="bg-gray-50/80">
                        <tr className="text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          <th className="px-4 py-3">Producto</th>
                          {/* Títulos abreviados; al pasar el ratón se ve el nombre completo */}
                          <th className="hidden px-3 py-3 text-right sm:table-cell" title="Precio">Precio</th>
                          <th className="hidden px-3 py-3 text-center sm:table-cell" title="Cantidad">Cant.</th>
                          <th className="px-3 py-3 text-right" title="Subtotal">Subtotal</th>
                          {!enPago && <th className="hidden px-3 py-3 text-center md:table-cell" title="Producción">Producción</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.isArray(selectedPedido.productos) && ordenarPorTamano(selectedPedido.productos).map((it: any) => (
                          <tr key={it.id} className="border-t border-gray-100 transition-colors hover:bg-muted/60">
                            <td className="px-3 py-3 align-middle sm:px-4">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="hidden h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100 ring-1 ring-gray-200 md:block">
                                  <img src={getImageUrl(it)} alt={it.producto_nombre || ''} className="h-full w-full object-cover" onError={(e) => {
                                  const t = e.currentTarget as HTMLImageElement;
                                  t.onerror = null;
                                  // Usar una imagen aleatoria del asset folder como fallback
                                  const fallbackImages = ['/asset/muestra1.jpeg', '/asset/muestra2.jpeg', '/asset/muestra3.jpeg', '/asset/muestra4.jpeg'];
                                  const randomFallback = fallbackImages[Math.floor(Math.random() * fallbackImages.length)];
                                  t.src = randomFallback;
                                  console.error('[Pedidos] image load failed, using fallback:', t.src);
                                  }} />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium leading-snug text-foreground [overflow-wrap:anywhere]"><NombreConMl nombre={String(it.producto_nombre || it.nombre || '-')} /></div>
                                  {/* Teléfono: cantidad, precio y producción debajo del nombre */}
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:hidden">
                                    <span className="tabular-nums"><span className={ROJO_FUERTE}>{it.cantidad}</span> × {fmtDinero(it.precio_venta)}</span>
                                    {!enPago && <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[10.5px] font-medium ${it.produccion_creada ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{it.produccion_creada ? 'Creada' : 'Pendiente'}</span>}
                                  </div>
                                  {esRegalo(it) && (
                                    <span className="mr-1 mt-0.5 inline-block rounded-full border border-[#b08a57]/50 bg-[#fbf5ea] px-2 py-0.5 text-[10.5px] font-semibold text-[#7a5c33]">Regalo · con el de 100 ml</span>
                                  )}
                                  {(it.set_etiqueta === 'mujer' || it.set_etiqueta === 'hombre') && (
                                    // Vino del Set toda ocasión de la tienda
                                    <span className="mt-0.5 inline-block rounded-full border border-[#b08a57]/50 px-2 py-0.5 text-[10.5px] font-semibold text-[#7a5c33]">{NOMBRE_SET[it.set_etiqueta as EtiquetaSet]}</span>
                                  )}
                                  <div className="mt-1 text-xs text-muted-foreground">
                                    {(() => {
                                      // Mostrar componentes asociados a la línea (si vienen) y/o componentes de la orden de producción referenciada
                                      const compsFromLine = Array.isArray(it?.componentes) ? it.componentes.map((c: any) => {
                                        const unit = Number(c?.cantidad_por_unidad ?? c?.cantidad ?? 0) || 0;
                                        const total = Number(c?.cantidad_total ?? (unit * Number(it?.cantidad ?? 1))) || 0;
                                        return {
                                          id: Number(c?.materia_prima_id ?? c?.id ?? 0) || null,
                                          nombre: c?.materia_prima_nombre ?? c?.materia_nombre ?? c?.nombre ?? null,
                                          unidad: c?.unidad ?? c?.u ?? '',
                                          cantidad: total,
                                        };
                                      }) : [];

                                      const refId = Number(it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? null);
                                      let compsFromOrder: any[] = [];
                                      if (Number.isFinite(refId) && refId > 0) {
                                        const od = ordenDetailsMap[refId];
                                        const ordObj = od?.orden ?? od ?? {};
                                        const compList = Array.isArray(od?.componentes) ? od.componentes : (Array.isArray(ordObj?.componentes) ? ordObj.componentes : []);
                                        if (Array.isArray(compList) && compList.length > 0) {
                                          compsFromOrder = compList.map((c: any) => {
                                            const cantidadPorUnidad = Number(c?.cantidad_por_unidad ?? c?.cantidad ?? 0) || 0;
                                            const cantidadTotal = Number(c?.cantidad_total ?? (cantidadPorUnidad * Number(ordObj?.cantidad ?? 0))) || 0;
                                            return {
                                              id: Number(c?.materia_prima_id ?? c?.id ?? 0) || null,
                                              nombre: c?.materia_prima_nombre ?? c?.materia_nombre ?? c?.nombre ?? null,
                                              unidad: c?.unidad ?? c?.u ?? '',
                                              cantidad: cantidadTotal,
                                            };
                                          });
                                        }
                                      }

                                      const combined = [...(compsFromLine || []), ...(compsFromOrder || [])];
                                      if (combined.length > 0) {
                                        if (enPago) return null; // la receta va en Producción
                                        return (
                                          <div className="mt-1 space-y-1 text-xs">
                                            {combined.map((c: any) => {
                                              const cid = Number(c?.id ?? c?.materia_prima_id ?? 0) || 0;
                                              const fallbackName = c?.materia_prima_nombre ?? c?.materia_nombre ?? c?.nombre ?? null;
                                              const resolvedName = (cid && materiasCostMap && (materiasCostMap[cid]?.nombre)) ? materiasCostMap[cid].nombre : (fallbackName ?? null);
                                              const displayName = resolvedName ?? `ID ${cid || ''}`;
                                              return (
                                                <div key={String(cid || displayName)} className="flex justify-between gap-2">
                                                  <div className="break-words">{displayName}</div>
                                                  <div className="shrink-0 text-right">{Number(c.cantidad || 0).toFixed(2)} {c.unidad ?? ''}</div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        );
                                      }

                                      // No hay componentes disponibles: mostrar botones de producción y eliminación.
                                      // En un pedido cancelado o completado no se produce ni se quita nada (2026-12-21).
                                      if (/^(cancel|complet)/i.test(String(selectedPedido?.estado || '').trim())) return null;
                                      return (
                                        <div className="mt-2 flex items-center gap-2">
                                          {/* Producción: Producir solo con el pedido pagado completo o marcado Por cobrar / Regalía */}
                                          {!enPago && (
                                            <Button size="sm" variant="outline" onClick={() => openProduceModalForLine(it)} disabled={!puedeProducir}
                                              title={puedeProducir ? 'Producir' : 'Primero se registra el pago (o se marca Por cobrar / Regalía)'}>Producir</Button>
                                          )}
                                          {/* Pago: Eliminar mientras no se haya producido ni pagado con Cashea */}
                                          {enPago && puedeCambiarPerfumes && (() => {
                                            const hasOrder = Boolean(it?.orden_produccion_id ?? it?.orden_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId);
                                            const createdFlag = (it?.produccion_creada === true);
                                            const canDelete = !hasOrder && !createdFlag;
                                            return (
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                                                onClick={(e) => { e.stopPropagation(); setDeleteLine(it); setDeleteUnits('1'); setDeleteModalOpen(true); }}
                                                disabled={!canDelete}
                                                title={canDelete ? 'Eliminar línea' : 'No se puede eliminar: orden de producción asociada'}
                                              >Eliminar</Button>
                                            );
                                          })()}
                                        </div>
                                      );
                                    })()}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums sm:table-cell">{fmtDinero(it.precio_venta)}</td>
                            <td className={`hidden px-3 py-3 text-center tabular-nums sm:table-cell ${ROJO_FUERTE}`}>{it.cantidad}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{fmtDinero(it.subtotal)}</td>
                            {!enPago && <td className="hidden px-3 py-3 text-center md:table-cell">
                              {it.produccion_creada ? (
                                <span className="inline-flex items-center rounded-full border border-green-200 bg-green-50 px-2 py-[3px] text-[11.5px] font-medium text-green-800">Creada</span>
                              ) : (
                                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-[3px] text-[11.5px] font-medium text-amber-800">Pendiente</span>
                              )}
                            </td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* PC grande: descuentos y recargos a la izquierda, total a la derecha */}
                  <div className={`space-y-4 xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-4 xl:space-y-0 ${enPago ? '' : 'hidden'}`}>
                    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                        <h3 className="font-bell-mt text-[19px] font-normal">Descuentos y recargos</h3>
                        {ajustesDirty && (
                          <Badge variant="secondary" className="bg-amber-200 text-amber-900">Cambios sin guardar</Badge>
                        )}
                      </div>
                      {ajustesDraft.length === 0 ? (
                        <div className="mt-3 text-sm text-muted-foreground">No hay ajustes registrados para este pedido.</div>
                      ) : (
                        <div className="mt-3 space-y-3">
                          {ajustesDraft.map((ajuste, index) => {
                            const previewRow = ajustesPreview.ajustes[index];
                            return (
                              <div key={ajuste.id ?? `ajuste-${index}`} className="grid grid-cols-2 gap-2 items-end rounded-xl border border-border p-2.5 md:grid-cols-[minmax(118px,1.2fr)_minmax(78px,0.8fr)_minmax(84px,0.9fr)_minmax(120px,2fr)_minmax(84px,0.9fr)_auto] md:gap-3 md:border-0 md:p-0">
                                <div className="col-span-1 md:col-span-1">
                                  <label className="text-xs text-muted-foreground">Tipo</label>
                                  <select
                                    value={ajuste.tipo}
                                    onChange={(e) => handleAjusteChange(index, 'tipo', e.target.value)}
                                    className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                  >
                                    <option value="descuento">Descuento</option>
                                    <option value="recargo">Recargo</option>
                                  </select>
                                </div>
                                <div className="col-span-1 md:col-span-1">
                                  <label className="text-xs text-muted-foreground">Modo</label>
                                  <select
                                    value={ajuste.modo}
                                    onChange={(e) => handleAjusteChange(index, 'modo', e.target.value)}
                                    className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                  >
                                    <option value="porcentaje">%</option>
                                    <option value="monto">Monto</option>
                                  </select>
                                </div>
                                <div className="col-span-1 md:col-span-1">
                                  <label className="text-xs text-muted-foreground">{ajuste.modo === 'porcentaje' ? 'Porcentaje' : 'Monto ($)'}</label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={ajuste.valor}
                                    onChange={(e) => handleAjusteChange(index, 'valor', e.target.value)}
                                    className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                  />
                                </div>
                                <div className="col-span-2 md:col-span-1">
                                  <label htmlFor={`motivo-ajuste-${index}`} className="text-xs text-muted-foreground">Motivo</label>
                                  {ajuste.tipo === 'recargo' ? (
                                    <select
                                      id={`motivo-ajuste-${index}`}
                                      value={ajuste.motivoOtro ? 'otro' : opcionRecargo(ajuste.motivo)}
                                      onChange={(e) => handleMotivoRecargo(index, e.target.value)}
                                      className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                    >
                                      <option value="" disabled>Elige el motivo</option>
                                      {MOTIVOS_RECARGO.map((m) => <option key={m} value={m}>{m}</option>)}
                                      <option value="otro">Otro</option>
                                    </select>
                                  ) : (
                                    <input
                                      id={`motivo-ajuste-${index}`}
                                      type="text"
                                      value={ajuste.motivo}
                                      onChange={(e) => handleAjusteChange(index, 'motivo', e.target.value)}
                                      className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                      placeholder="Ej. Descuento promocional"
                                    />
                                  )}
                                </div>
                                {ajuste.tipo === 'recargo' && (ajuste.motivoOtro || opcionRecargo(ajuste.motivo) === 'otro') && (
                                  <div className="col-span-2 md:order-last md:col-span-full">
                                    <label htmlFor={`motivo-otro-${index}`} className="text-xs text-muted-foreground">¿Cuál es el motivo?</label>
                                    <input
                                      id={`motivo-otro-${index}`}
                                      type="text"
                                      autoFocus={ajuste.motivoOtro && !ajuste.motivo}
                                      value={ajuste.motivo}
                                      onChange={(e) => handleAjusteChange(index, 'motivo', e.target.value)}
                                      className="h-9 w-full rounded-[10px] border border-input bg-background px-2.5 text-sm outline-none focus:border-foreground"
                                      placeholder="Ej. Empaque especial"
                                    />
                                  </div>
                                )}
                                <div className="col-span-1 md:col-span-1">
                                  <label className="text-xs text-muted-foreground">Monto</label>
                                  <div className="flex h-9 items-center justify-end rounded-[10px] bg-muted px-2.5 text-sm font-semibold tabular-nums">
                                    {previewRow ? `$${previewRow.monto_aplicado.toFixed(2)}` : '$0.00'}
                                  </div>
                                </div>
                                <div className="col-span-1 flex justify-end md:col-span-1">
                                  <Button size="sm" variant="destructive" onClick={() => handleRemoveAjuste(index)} className="h-9 w-full md:w-auto">
                                    Quitar
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {tienePagos ? (
                        <p className="mt-3 text-xs text-muted-foreground">Con pagos registrados ya no se cambian los descuentos ni los recargos.</p>
                      ) : (
                      <div className="mt-4 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" onClick={handleAddAjuste}>Agregar ajuste</Button>
                          <Button size="sm" variant="ghost" onClick={handleResetAjustes} disabled={!ajustesDirty}>Restablecer</Button>
                        </div>
                        <div className="flex items-center gap-2">
                          {ajustesError && <span className="text-xs text-red-500">{ajustesError}</span>}
                          <Button size="sm" onClick={handleSaveAjustes} disabled={!ajustesDirty || ajustesSaving}>
                            {ajustesSaving ? 'Guardando...' : 'Guardar ajustes'}
                          </Button>
                        </div>
                      </div>
                      )}
                      <div className="mt-3 text-xs text-muted-foreground">
                        Vista previa: Subtotal ${ajustesPreview.total_base.toFixed(2)}
                        {ajustesPreview.descuento_cupon > 0 && ` - cupón $${ajustesPreview.descuento_cupon.toFixed(2)}`}
                        {ajustesPreview.descuento_mayor > 0 && ` - al mayor $${ajustesPreview.descuento_mayor.toFixed(2)}`}
                        {ajustesPreview.total_descuentos > 0 && ` - $${ajustesPreview.total_descuentos.toFixed(2)}`}
                        {ajustesPreview.total_recargos > 0 && ` + $${ajustesPreview.total_recargos.toFixed(2)}`}
                        {' = '}
                        <strong>${ajustesPreview.total_final.toFixed(2)}</strong>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 text-right space-y-1.5 xl:max-w-none">
                        <div className="text-sm text-gray-500">Subtotal</div>
                        <div className="text-sm font-medium">${persistedTotals.base.toFixed(2)}</div>
                        {cuponDetalle && (
                          <div className="text-sm text-amber-700">
                            - Cupón {cuponDetalle.codigo}{cuponDetalle.pct ? ` (${cuponDetalle.pct})` : ''}: ${cuponDetalle.descuento.toFixed(2)}
                          </div>
                        )}
                        {mayorDetalle && !mayorDetalle.quitado && (
                          <div className="text-sm text-amber-700">
                            - Descuento al mayor{mayorDetalle.pct ? ` (${mayorDetalle.pct})` : ''}: ${mayorDetalle.descuento.toFixed(2)}
                          </div>
                        )}
                        {persistedTotals.descuentosAjustes > 0 && (
                          <div className="text-sm text-red-500">- Descuentos: ${persistedTotals.descuentosAjustes.toFixed(2)}</div>
                        )}
                        {persistedTotals.recargos > 0 && (
                          <div className="text-sm text-foreground">+ Recargos: ${persistedTotals.recargos.toFixed(2)}</div>
                        )}
                        <div className="mt-2 border-t border-border pt-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total final</div>
                        <div className="font-bell-mt text-[34px] leading-tight text-foreground">${persistedTotals.final.toFixed(2)}</div>
                        {tasaActual ? (
                          <div className="text-sm text-muted-foreground">
                            Convertido: <strong>{tasaSimbolo} {roundMoney(persistedTotals.final * tasaActual).toFixed(2)}</strong>
                          </div>
                        ) : null}
                        {ajustesDirty && (
                          <div className="mt-2 text-xs text-amber-600">
                            Vista previa sin guardar: ${ajustesPreview.total_final.toFixed(2)}
                            {tasaActual ? ` • ${tasaSimbolo} ${roundMoney(ajustesPreview.total_final * tasaActual).toFixed(2)}` : ''}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  {/* Vista de pagos en solo lectura (se puede abrir para pedidos completados) */}
                  {enPago && selectedPedido && showPaymentsView && (
                    <PagosDelPedido
                      pedidoId={Number(selectedPedido.id)}
                      pagos={((selectedPedido.pagos || selectedPedido.pagos_venta || selectedPedido.payments) || []) as any[]}
                      total={persistedTotals.final}
                      onCerrar={() => setShowPaymentsView(false)}
                      puedeCorregir={puedeCorregirPagos}
                      bancos={directBancos as any[]}
                      formas={directFormas as any[]}
                      onCorregido={async () => {
                        toast.success('Pago corregido');
                        const id = Number(selectedPedido.id);
                        const fresh = await getPedidoVenta(id);
                        try {
                          const pagos = await getPagosByPedido(id);
                          if (Array.isArray(pagos)) fresh.pagos = pagos;
                          else if (pagos && Array.isArray((pagos as any).data)) fresh.pagos = (pagos as any).data;
                        } catch (e) { console.debug(e); }
                        setSelectedPedido(fresh);
                        try { await refreshPagosMap(); } catch (e) { console.debug(e); }
                      }}
                    />
                  )}

                  {/* Formulario compacto para añadir pago directamente (útil cuando pedido ya está completado) */}
                  {enPago && selectedPedido && selectedPedido.estado === 'Completado' && (
                    isPedidoPaid(selectedPedido) ? (
                      <div className="mt-4 p-4 bg-green-50 border rounded text-sm text-green-800">
                        <div className="font-medium">Pedido pagado</div>
                        <div>El pedido ya está pagado en su totalidad. No se pueden registrar pagos adicionales.</div>
                      </div>
                    ) : (
                      <div className="mt-4 p-4 bg-white border rounded">
                        <div className="font-medium mb-2">Registrar pago adicional</div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                          <div>
                            <label className="block text-xs">Monto</label>
                            <input type="number" step="0.01" className="mt-1 w-full border rounded px-2 py-1" value={directMonto} onChange={(e) => setDirectMonto(e.target.value)} />
                          </div>
                          <div>
                            <label className="block text-xs">Forma</label>
                            <select className="mt-1 w-full border rounded px-2 py-1" value={directFormaId ?? ''} onChange={(e) => setDirectFormaId(e.target.value ? Number(e.target.value) : null)}>
                              <option value="">-- forma --</option>
                              {directFormas.map((f: any) => <option key={f.id} value={f.id}>{f.nombre ?? f.name}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs">Banco</label>
                            <select className="mt-1 w-full border rounded px-2 py-1" value={directBancoId ?? ''} onChange={(e) => setDirectBancoId(e.target.value ? Number(e.target.value) : null)}>
                              <option value="">-- banco (opcional) --</option>
                              {directBancos.map((b: any) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs">Referencia</label>
                            <input type="text" className="mt-1 w-full border rounded px-2 py-1" value={directReferencia} onChange={(e) => setDirectReferencia(e.target.value)} />
                          </div>
                          <div>
                            <label className="block text-xs">Fecha</label>
                            <input type="date" className="mt-1 w-full border rounded px-2 py-1" value={directFecha} onChange={(e) => setDirectFecha(e.target.value)} />
                          </div>
                          <div className="sm:col-span-3 text-right">
                            <Button size="sm" onClick={async () => {
                              if (!selectedPedido?.id) return;
                              // Protección: si el pedido ya está pagado completamente, no permitir crear pagos
                              if (isPedidoPaid(selectedPedido)) { toast.error('El pedido ya está pagado en su totalidad.'); return; }
                              const m = Number(String(directMonto).replace(',', '.'));
                              // Validaciones
                              if (!directFormaId || !Number.isInteger(Number(directFormaId))) { toast.error('Seleccione una forma de pago válida.'); return; }
                              if (!Number.isFinite(m) || m <= 0) { toast.error('El monto debe ser un número mayor que 0.'); return; }
                              const forma = directFormas.find((f: any) => Number(f.id) === Number(directFormaId));
                              const nombre = String(forma?.nombre || forma?.name || '').toLowerCase();
                              const requiresBank = nombre.includes('transfer') || nombre.includes('transferencia') || nombre.includes('pago movil') || nombre.includes('pago móvil') || nombre.includes('zelle') || nombre.includes('spei');
                              if (requiresBank && (!directBancoId || !Number.isInteger(Number(directBancoId)))) { toast.error('Seleccione un banco para esta forma de pago.'); return; }
                              if (directReferencia && String(directReferencia).length > 255) { toast.error('Referencia demasiado larga'); return; }
                              if (directFecha) {
                                const d = new Date(directFecha);
                                if (isNaN(d.getTime())) { toast.error('Fecha de transacción inválida.'); return; }
                              }

                              // Comprobar tasa para el banco si aplica
                              if (directBancoId) {
                                try {
                                  const banco = directBancos.find((b: any) => Number(b.id) === Number(directBancoId));
                                  const moneda = banco?.moneda ?? banco?.currency ?? null;
                                  let hasTasa = false;
                                  if (moneda) {
                                    const t = await getTasaBySimbolo(String(moneda));
                                    if (t && Number.isFinite(Number(t.monto)) && Number(t.monto) > 0) hasTasa = true;
                                    else {
                                      try {
                                        const all = await getTasasCambio();
                                        const list = Array.isArray(all) ? all : (all?.data || []);
                                        const clean = (s: any) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                                        const target = clean(moneda);
                                        for (const it of list) {
                                          const s = clean(it.simbolo ?? it.simbol ?? it.symbol ?? '');
                                          if (!s) continue;
                                          if (s === target || s.includes(target) || target.includes(s)) {
                                            if (Number.isFinite(Number(it.monto)) && Number(it.monto) > 0) { hasTasa = true; break; }
                                          }
                                        }
                                      } catch (e) { console.debug(e); }
                                    }
                                  }
                                  if (!hasTasa) {
                                    const ok = window.confirm(`No hay tasa activa para la moneda ${moneda || 'desconocida'}. ¿Desea continuar?`);
                                    if (!ok) return;
                                  }
                                } catch (e) { const ok = window.confirm('No se pudo comprobar la tasa del banco. ¿Desea continuar?'); if (!ok) return; }
                              }

                              setDirectLoading(true);
                              try {
                                const payload: any = { pedido_venta_id: selectedPedido.id, forma_pago_id: directFormaId, monto: m };
                                if (directBancoId) payload.banco_id = directBancoId;
                                if (directReferencia) payload.referencia = directReferencia;
                                if (directFecha) {
                                  try {
                                    const now = new Date();
                                    const hh = String(now.getHours()).padStart(2, '0');
                                    const mm = String(now.getMinutes()).padStart(2, '0');
                                    const ss = String(now.getSeconds()).padStart(2, '0');
                                    const iso = new Date(`${directFecha}T${hh}:${mm}:${ss}`);
                                    payload.fecha_transaccion = iso.toISOString();
                                  } catch (err) {
                                    payload.fecha_transaccion = new Date().toISOString();
                                  }
                                }
                                // Debug: registrar payload enviado
                                try {
                                  // asegurar client_uid en payload para idempotencia backend
                                  payload.client_uid = payload.client_uid ?? makeClientUid();
                                  // Adjuntar tasa/moneda detectada para este banco/forma si está disponible
                                  try {
                                    let monedaDetected: string | null = null;
                                    // Priorizar moneda indicada en la forma de pago (directFormas[].detalles)
                                    try {
                                      const formaObj = directFormas.find((f: any) => Number(f.id) === Number(directFormaId));
                                      const detalles = formaObj?.detalles ?? null;
                                      if (detalles) {
                                        if (typeof detalles === 'string') {
                                          try { const parsed = JSON.parse(detalles); monedaDetected = parsed?.moneda ?? parsed?.simbolo ?? parsed?.symbol ?? detalles; } catch (e) { monedaDetected = detalles; }
                                        } else if (typeof detalles === 'object') {
                                          monedaDetected = detalles?.moneda ?? detalles?.simbolo ?? detalles?.symbol ?? null;
                                        }
                                      }
                                    } catch (e) { console.debug(e); }
                                    // Si no hay moneda en la forma, fallback a la del banco
                                    if (!monedaDetected && payload.banco_id) {
                                      const banco = directBancos.find((b: any) => Number(b.id) === Number(payload.banco_id));
                                      monedaDetected = banco?.moneda ?? banco?.currency ?? null;
                                    }
                                    // fallback a moneda del pedido
                                    if (!monedaDetected && selectedPedido) {
                                      monedaDetected = selectedPedido?.tasa_simbolo ?? selectedPedido?.tasa?.simbolo ?? null;
                                    }
                                    if (monedaDetected) {
                                      const clean = String(monedaDetected).toUpperCase().replace(/[^A-Z0-9]/g, '') || null;
                                      payload.moneda = clean;
                                      const tobj = await getTasaBySimbolo(clean);
                                      if (tobj && Number.isFinite(Number(tobj.monto))) {
                                        payload.tasa = Number(tobj.monto);
                                        payload.tasa_simbolo = clean;
                                        payload.tasa_monto = Number(tobj.monto);
                                      }
                                    }
                                  } catch (e) { console.debug(e); }
                                  // Log payload to console for debugging

                                  console.debug('create-pago-payload', payload);
                                  // Evitar crear duplicados idénticos en vuelo
                                  const key = JSON.stringify(payload);
                                  if (directInFlight.current.has(key)) {
                                    console.debug('create-pago-skip-duplicate-inflight', { payload });
                                  } else {
                                    directInFlight.current.add(key);
                                    try {
                                      // Intentar endpoint específico por pedido primero
                                      try {
                                        await apiFetch(`/pedidos-venta/${selectedPedido.id}/pagos`, { method: 'POST', body: JSON.stringify(payload) });
                                        console.debug('create-pago-pedidos-success');
                                      } catch (errInner) {
                                        console.debug('create-pago-pedidos-failed, intentando /pagos directo', { errInner });
                                        try {
                                          await apiFetch('/pagos', { method: 'POST', body: JSON.stringify(payload) });
                                          console.debug('create-pago-pagos-direct-success');
                                        } catch (err2) {
                                          console.debug('create-pago-pagos-direct-failed, intentando fallback envuelto', { err2 });
                                          await apiFetch('/pagos', { method: 'POST', body: JSON.stringify({ pago: payload }) });
                                          console.debug('create-pago-fallback-success');
                                        }
                                      }
                                    } finally {
                                      try { directInFlight.current.delete(key); } catch (e) { console.debug(e); }
                                    }
                                  }
                                } catch (err: any) { console.debug(err); }
                                toast.success('Pago registrado');
                                // refrescar detalle y obtener pagos por pedido
                                const fresh = await getPedidoVenta(selectedPedido.id);
                                try {
                                  const pagos = await getPagosByPedido(selectedPedido.id);
                                  if (Array.isArray(pagos)) fresh.pagos = pagos;
                                  else if (pagos && Array.isArray((pagos as any).data)) fresh.pagos = (pagos as any).data;
                                } catch (e) {
                                  console.debug(e);
                                }
                                setSelectedPedido(fresh);
                                // Actualizar el mapa de pagos global para que el listado refleje el nuevo pago
                                try { await refreshPagosMap(); } catch (e) { console.debug(e); }
                              } catch (err: any) {
                                console.error('Error creando pago', err);
                                toast.error(parseApiError(err) || (err?.message ?? 'Error creando pago'));
                              } finally {
                                setDirectLoading(false);
                                // limpiar campos
                                setDirectMonto(''); setDirectReferencia(''); setDirectFecha(''); setDirectBancoId(null); setDirectFormaId(null);
                              }
                            }} disabled={directLoading}>
                              {directLoading ? 'Enviando...' : 'Registrar pago'}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>
              ) : (
                <div className="py-12 text-center text-gray-400">No hay detalle disponible</div>
              )}
            </div>

            {/* Modal para agregar producto al pedido */}
            <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
              <DialogContent className="max-w-md rounded-2xl border border-border bg-card shadow-lg overflow-visible">
                <DialogHeader>
                  <DialogTitle>Agregar producto</DialogTitle>
                  <DialogDescription>Agregar un nuevo producto a este pedido.</DialogDescription>
                </DialogHeader>
                <div className="p-2 space-y-3">
                  <div className="relative">
                    <label className="text-sm">Producto</label>
                    <input type="text" placeholder="Escribe para buscar producto..." className="w-full mt-1 border rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-border" value={productSearchTerm} onChange={(e) => { setProductSearchTerm(e.target.value); setShowProductDropdown(true); setAddProductId(null); setPresentacionesOptions([]); setAddPresentacionId(null); setAddPrecio(null); }} />
                    {showProductDropdown && (
                      <ul className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-auto bg-white border rounded shadow">
                        {productSearchLoading ? (
                          <li className="p-2 text-sm text-gray-500">Buscando...</li>
                        ) : (productosOptions && productosOptions.length > 0) ? (
                          productosOptions.map((pr: any) => (
                            <li key={pr.id} className="p-2 hover:bg-muted cursor-pointer text-sm" onClick={async () => { setAddProductId(Number(pr.id)); setProductSearchTerm(pr.nombre ?? pr.name ?? pr.producto_nombre ?? `#${pr.id}`); setShowProductDropdown(false); await loadPresentacionesForProduct(Number(pr.id)); }}>
                              {pr.nombre ?? pr.name ?? pr.producto_nombre ?? `#${pr.id}`}
                              {/* Nombre Mirra de la ficha (también se puede buscar por él) */}
                              {pr.ficha?.nombre_mirra && <span className="block text-xs text-gray-500">{pr.ficha.nombre_mirra}</span>}
                              {/* Oculto en la tienda: el cliente no lo ve, pero se puede vender desde aquí */}
                              {pr.oculto && <span className="mt-0.5 inline-block rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Oculto en la tienda</span>}
                            </li>
                          ))
                        ) : (
                          <li className="p-2 text-sm text-gray-500">No se encontraron productos</li>
                        )}
                      </ul>
                    )}
                  </div>
                  <div>
                    <label className="text-sm">Presentación</label>
                    {!addProductId ? (
                      <div className="mt-1 text-sm text-gray-500">Seleccione un producto primero</div>
                    ) : (
                      <div className="mt-1 grid gap-2">
                        {presentacionesOptions.length === 0 ? (
                          <div className="text-sm text-gray-500">No hay presentaciones disponibles</div>
                        ) : (
                          presentacionesOptions.map((pr: any) => (
                            <label key={pr.id} className="flex items-center gap-2 p-2 border rounded hover:bg-muted cursor-pointer">
                              <input type="radio" name="presentacion" className="w-4 h-4" checked={Number(addPresentacionId) === Number(pr.id)} onChange={() => { setAddPresentacionId(Number(pr.id)); setAddPrecio(pr.precio_venta ?? null); }} />
                              <div className="flex-1 text-sm">
                                <div className="font-medium">{pr.nombre ?? `#${pr.id}`}</div>
                                {pr.precio_venta ? <div className="text-xs text-gray-500">{pr.precio_venta}</div> : null}
                              </div>
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-sm">Cantidad</label>
                    <input type="number" min={1} step={1} className="w-full mt-1 border rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-border" value={addCantidad} onChange={(e) => { const parsed = parseInt(String(e.target.value), 10); setAddCantidad(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1); }} />
                    <div className="text-xs text-gray-500 mt-1">Ingrese un número entero (unidades)</div>
                  </div>
                  <div>
                    <label className="text-sm">Precio unitario (desde presentación)</label>
                    <input type="number" readOnly className="w-full mt-1 border rounded px-2 py-1 bg-gray-100" value={(addPrecio !== null && addPrecio !== undefined) ? addPrecio : ''} />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setAddModalOpen(false)} disabled={addSubmitting} className="hover:bg-muted">Cancelar</Button>
                  <Button disabled={addSubmitting} onClick={async () => {
                    if (!selectedPedido?.id) return;
                    if ((selectedPedido?.estado || '').toString().toLowerCase() === 'completado' || (selectedPedido?.estado || '').toString().toLowerCase() === 'cancelado') {
                      toast.error('No se pueden agregar líneas a un pedido completado o cancelado');
                      return;
                    }
                    if (!addProductId) { toast.error('Seleccione un producto'); return; }
                    if (!addCantidad || Number(addCantidad) < 1) { toast.error('Ingrese una cantidad válida (entera mayor o igual a 1)'); return; }
                    // Si se seleccionó presentación, validar pertenece al producto
                    if (addPresentacionId) {
                      const ok = presentacionesOptions.find((p) => Number(p.id) === Number(addPresentacionId));
                      if (!ok) { toast.error('La presentación seleccionada no pertenece al producto'); return; }
                    }
                    setAddSubmitting(true);
                    const line: any = { producto_id: Number(addProductId), cantidad: Number(addCantidad) };
                    if (addPresentacionId) line.formula_id = Number(addPresentacionId);
                    // incluir precio_unitario si fue seleccionado desde la presentación
                    if (addPrecio !== null && addPrecio !== undefined) line.precio_venta = Number(addPrecio);
                    // mapear presentación/tamaño si aplica (tamano_id puede ser distinto dependiendo del backend)
                    if (addPresentacionId) line.tamano_id = Number(addPresentacionId);
                    // incluir snapshot nombre_producto para mayor compatibilidad (opcional)
                    try {
                      const prod = productosOptions.find((p: any) => Number(p.id) === Number(addProductId));
                      if (prod && (prod.nombre || prod.name || prod.producto_nombre)) line.nombre_producto = prod.nombre ?? prod.name ?? prod.producto_nombre;
                    } catch (e) { /* ignore */ }
                    const payload = { productos: [line] };
                    try {
                      console.debug('ADD-PEDIDO request', { endpoint: `/pedidos-venta/${selectedPedido.id}/items`, payload });
                      await apiFetch(`/pedidos-venta/${selectedPedido.id}/items`, { method: 'POST', body: JSON.stringify(payload) });
                      toast.success('Producto agregado');
                      setAddModalOpen(false);
                      await openDetalle(selectedPedido.id);
                    } catch (err: any) {
                      console.error('Error agregando producto al pedido', err);
                      // Si el backend falla por ausencia de columna producto_id, reintentar con producto_terminado_id
                      const raw = String(err?.message || err || '').toLowerCase();
                      if (raw.includes('column "producto_id" does not exist') || raw.includes('column \"producto_id\" does not exist') || raw.includes('producto_id')) {
                        try {
                          const altLine: any = { cantidad: Number(addCantidad) };
                          // usar producto_terminado_id como fallback para tablas que nombran la columna así
                          altLine.producto_terminado_id = Number(addProductId);
                          if (addPresentacionId) altLine.formula_id = Number(addPresentacionId);
                          const altPayload = { productos: [altLine] };
                          console.debug('ADD-PEDIDO retry with producto_terminado_id', { endpoint: `/pedidos-venta/${selectedPedido.id}/items`, altPayload });
                          await apiFetch(`/pedidos-venta/${selectedPedido.id}/items`, { method: 'POST', body: JSON.stringify(altPayload) });
                          toast.success('Producto agregado (fallback producto_terminado_id)');
                          setAddModalOpen(false);
                          await openDetalle(selectedPedido.id);
                        } catch (err2: any) {
                          console.error('Fallback adding product also failed', err2);
                          const friendly = parseApiError(err2) || (err2?.message ?? 'No se pudo agregar el producto (fallback)');
                          toast.error(friendly);
                        } finally {
                          setAddSubmitting(false);
                        }
                        return;
                      }

                      // intentar extraer mensaje JSON si existe
                      let friendly = parseApiError(err) || (err?.message ?? 'No se pudo agregar el producto');
                      try {
                        const txt = String(err?.message || err || '');
                        const parsed = JSON.parse(txt);
                        if (parsed && parsed.error) friendly = parsed.error;
                      } catch (e) {
                        // noop
                      }
                      // Si el error advierte sobre migraciones o columnas faltantes, añadir hint
                      if (raw.includes('column') && raw.includes('does not exist')) {
                        friendly += '. Posible esquema desactualizado: ejecutar migraciones en backend.';
                      }
                      toast.error(friendly);
                    } finally {
                      setAddSubmitting(false);
                    }
                  }} className="bg-foreground text-white hover:bg-black">{addSubmitting ? 'Enviando...' : 'Agregar'}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Formulario de registro de pago embebido en el detalle del pedido (se muestra dentro del dialog) */}
            {selectedPedido && showPaymentInline && (
              <div className="flex-none sm:flex-1 sm:min-h-0 p-0 sm:overflow-y-auto tablet:flex-none tablet:overflow-visible bajo:flex-none bajo:overflow-visible">
                <PaymentByBank
                  embedded={true}
                  pedidoId={selectedPedido?.id ?? 0}
                  onPedidoActualizado={(fresh: any) => {
                    const id = Number(fresh?.id);
                    if (!id) return;
                    setSelectedPedido((s: any) => (s && Number(s.id) === id ? { ...s, ...fresh } : s));
                    setPedidos((list) => (Array.isArray(list) ? list.map((p: any) => (p.id === id ? { ...p, ...fresh } : p)) : list));
                  }}
                  onSuccess={async (data: any) => {
                    const currentId = selectedPedido?.id;
                    if (data?.solo_pago) {
                      setShowPaymentInline(false);
                      void refreshPagosMap();
                      if (currentId) await openDetalle(Number(currentId));
                      setParteVentana('prod');
                      return;
                    }
                    // Para que el listado muestre 'Pagado'. Sin esperar: la ventana se cierra ya.
                    void refreshPagosMap();
                    toast.success('Pedido completado y pago registrado');
                    setSelectedPedido((s: any) => {
                      if (!s || s.id !== currentId) return s;
                      const total_base = roundMoney(data?.total_base ?? s.total_base ?? s.total ?? 0);
                      const total_descuentos = roundMoney(data?.total_descuentos ?? s.total_descuentos ?? 0);
                      const total_recargos = roundMoney(data?.total_recargos ?? s.total_recargos ?? 0);
                      const total_final = roundMoney(data?.total_final ?? data?.total ?? s.total_final ?? s.total ?? 0);
                      return {
                        ...s,
                        estado: 'Completado',
                        ajustes: Array.isArray(data?.ajustes) ? data.ajustes : s.ajustes,
                        total_base,
                        total_descuentos,
                        total_recargos,
                        total_final,
                        total: total_final,
                      };
                    });
                    setPedidos((list) =>
                      list.map((p) => {
                        if (p.id !== currentId) return p;
                        const total_base = roundMoney(data?.total_base ?? p.total_base ?? p.total ?? 0);
                        const total_descuentos = roundMoney(data?.total_descuentos ?? p.total_descuentos ?? 0);
                        const total_recargos = roundMoney(data?.total_recargos ?? p.total_recargos ?? 0);
                        const total_final = roundMoney(data?.total_final ?? data?.total ?? p.total_final ?? p.total ?? 0);
                        return {
                          ...p,
                          estado: 'Completado',
                          ajustes: Array.isArray(data?.ajustes) ? data.ajustes : p.ajustes,
                          total_base,
                          total_descuentos,
                          total_recargos,
                          total_final,
                          total: total_final,
                        };
                      })
                    );
                    if (Array.isArray(data?.ajustes)) {
                      ensureAjustesFromPedido({ ajustes: data.ajustes });
                    }
                    setShowPaymentInline(false);
                    setIsDetailOpen(false);
                  }}
                  onClose={() => setShowPaymentInline(false)}
                />
              </div>
            )}

            {/* Teléfono: fijo abajo y compacto (menos alto) para que se vean los productos; tablet y PC igual que antes */}
            {/* Mientras se registra el pago, el pie del pedido se oculta: el pago tiene su propio botón */}
            <DialogFooter className={`${showPaymentInline ? 'hidden' : ''} sticky bottom-0 sm:static tablet:sticky p-2.5 sm:p-4 bg-card border-t border-border shrink-0 z-10 mt-auto w-full flex-col sm:flex-col sm:space-x-0 gap-1.5 sm:gap-2 shadow-[0_-6px_20px_rgba(15,23,42,0.04)]`}>
              {/* Resumen por tamaño, a la vista justo antes de completar (sirve para revisar el paquete) */}
              <ResumenTamanos lineas={selectedPedido?.productos} conTotal className="w-full" />
              <div className="w-full flex flex-col md:flex-row tabletv:flex-wrap items-stretch md:items-center justify-between gap-2">
                <div className="grid grid-cols-1 gap-1.5 sm:gap-2 md:flex">
                  {enPago ? (<>
                  <Button size="lg" variant="default" onClick={() => {
                    if (ajustesDirty) {
                      toast.error('Guarda los ajustes antes de registrar el pago');
                      return;
                    }
                    setShowPaymentInline(true);
                  }} disabled={esCanceladoSel || esCompletadoSel || pagadoCompleto || ajustesDirty} className="h-10 sm:h-11 bg-foreground text-white hover:bg-black">
                    Registrar pago
                  </Button>
                  {(tienePagos || esCompletadoSel) && (
                    <Button size="lg" className="h-10 sm:h-11" variant={showPaymentsView ? 'default' : 'outline'} onClick={() => {
                      if (showPaymentsView) {
                        setShowPaymentsView(false);
                      } else {
                        setShowPaymentsView(true);
                        setTimeout(irAPagos, 50);
                      }
                    }}>
                      {showPaymentsView ? 'Ocultar pagos' : 'Ver pagos'}
                    </Button>
                  )}
                  {!tienePagos && !esCompletadoSel && (
                    <Button size="lg" variant="outline" className="h-10 sm:h-11 border-amber-600/40 bg-transparent text-amber-800 hover:bg-amber-50 hover:text-amber-900" onClick={() => void marcarSinPago()} disabled={completing || esCanceladoSel || marcadoSinPago || ajustesDirty}>
                      {completing ? 'Procesando...' : 'Sin registrar pago'}
                    </Button>
                  )}
                  </>) : (
                    <Button size="lg" onClick={() => void completarDesdeProduccion()} disabled={completandoProduccion || !puedeProducir || hasPendingProductionLines(selectedPedido) || ajustesDirty} className="h-10 sm:h-11 bg-foreground text-white hover:bg-black">
                      {completandoProduccion ? 'Completando...' : esCompletadoSel ? 'Pedido completado' : 'Completar pedido'}
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:gap-2 md:flex">
                  {selectedPedido?.estado === 'Cancelado' ? (
                    <Button variant="outline" onClick={handleActivarPedido} disabled={canceling} className="h-9 sm:h-10 border-emerald-300 bg-transparent text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900">
                      {canceling ? 'Procesando...' : 'Activar pedido'}
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={handleCancelarPedido} disabled={canceling || esCompletadoSel || tienePagos} title={tienePagos ? 'Tiene pagos: no se cancela (se hace una devolución)' : undefined} className="h-9 sm:h-10 border-red-200 bg-transparent text-red-700 hover:bg-red-50 hover:text-red-800">
                      {canceling ? 'Procesando...' : 'Cancelar pedido'}
                    </Button>
                  )}
                  <Button variant="ghost" className="h-9 sm:h-10" onClick={closeDetalle}>Cerrar</Button>
                </div>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ElegirSinPago abierto={!!elegirSinPago} onElegir={(tipo) => elegirSinPago?.(tipo)} />
        {/* Modal de confirmación para eliminar línea */}
        <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
          <DialogContent className="max-w-md bg-white rounded-lg shadow-lg border">
            <DialogHeader>
              <DialogTitle>Eliminar línea</DialogTitle>
              <DialogDescription>Confirme la eliminación de la línea del pedido. Esta acción no se puede deshacer.</DialogDescription>
            </DialogHeader>
            {(() => {
              const lineQuantity = Number(deleteLine?.cantidad) || 1;
              const lineName = deleteLine ? `${deleteLine.producto_nombre || deleteLine.nombre || 'Línea #' + deleteLine.id}` : '¿Eliminar esta línea?';
              const units = Number(deleteUnits);
              const validUnits = Number.isInteger(units) && units >= 1 && units <= lineQuantity;
              return (
                <>
                  <div className="space-y-3 p-2">
                    <div className="text-sm">{lineName}{lineQuantity > 1 ? ` (${lineQuantity} unidades)` : ''}</div>
                    {lineQuantity > 1 && (
                      <label className="block space-y-1 text-sm">
                        <span className="font-medium">Unidades a quitar</span>
                        <input
                          type="number"
                          min={1}
                          max={lineQuantity}
                          step={1}
                          value={deleteUnits}
                          onChange={(e) => setDeleteUnits(e.target.value)}
                          className="w-28 rounded border px-2 py-1"
                        />
                        <span className="block text-xs text-muted-foreground">Máximo {lineQuantity}</span>
                      </label>
                    )}
                  </div>
                  <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={() => { setDeleteModalOpen(false); setDeleteLine(null); }} disabled={deleteSubmitting}>Cancelar</Button>
                    {lineQuantity > 1 && units < lineQuantity && (
                      <Button variant="destructive" onClick={() => void handleDeleteLineConfirmed(units)} disabled={deleteSubmitting || !validUnits}>
                        {deleteSubmitting ? 'Quitando...' : `Quitar ${validUnits ? units : ''} ${units === 1 ? 'unidad' : 'unidades'}`}
                      </Button>
                    )}
                    <Button variant="destructive" onClick={() => void handleDeleteLineConfirmed('all')} disabled={deleteSubmitting}>
                      {deleteSubmitting ? 'Eliminando...' : lineQuantity > 1 ? 'Quitar todas' : 'Eliminar'}
                    </Button>
                  </DialogFooter>
                </>
              );
            })()}
          </DialogContent>
        </Dialog>
        {/* Modal para producir desde una línea del pedido */}
        <Dialog open={prodModalOpen} onOpenChange={setProdModalOpen}>
          <DialogContent className="max-w-lg rounded-2xl border border-border bg-card shadow-lg">
            <DialogHeader>
              <DialogTitle>Producir</DialogTitle>
              <DialogDescription>Crear producción a partir de la fórmula asociada a la línea.</DialogDescription>
            </DialogHeader>
            <div className="p-2 space-y-3">
              <div>
                <div className="text-sm text-muted-foreground">Producto / Fórmula</div>
                <div className="text-lg font-semibold">{prodLine?.producto_nombre ?? prodLine?.nombre ?? prodLine?.formula_nombre ?? `#${prodLine?.formula_id ?? prodLine?.id ?? ''}`}</div>
              </div>
              <div>
                <label className="text-sm">Cantidad a producir</label>
                <input
                  type="number"
                  readOnly
                  aria-readonly="true"
                  value={prodCantidad.toFixed(2)}
                  className="w-full mt-1 border rounded px-2 py-1 bg-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                />

              </div>
              {/* Componentes editables (según fórmula). Se cargan en prodComponents al abrir el modal */}
              {Array.isArray(prodComponents) && prodComponents.length > 0 ? (
                <div>

                  <ul className="list-none text-sm mt-2 space-y-2">
                    {prodComponents.map((c: any, idx: number) => {
                      const cid = Number(c?.materia_prima_id ?? c?.id ?? 0) || 0;
                      const fallbackName = c?.nombre ?? c?.materia_prima_nombre ?? c?.materia_nombre ?? null;
                      const resolvedName = (cid && materiasCostMap && materiasCostMap[cid] && (materiasCostMap[cid].nombre || materiasCostMap[cid].nombre)) ? (materiasCostMap[cid].nombre) : (fallbackName ?? null);
                      const displayName = resolvedName ?? `ID ${cid || idx}`;
                      return (
                        <li key={String(cid || idx)} className="flex items-center justify-between gap-2">
                          <div className="flex-1 break-words text-sm">{displayName}</div>
                          <div className="w-40 flex items-center gap-2">
                            <input
                              type="number"
                              min={0.01}
                              step={0.01}
                              className="w-24 text-right border rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                              value={(Number(c.cantidad_editable ?? 0)).toFixed(2)}
                              onChange={(e) => {
                                const raw = String(e.target.value).replace(',', '.');
                                const parsed = Number(raw);
                                const val = Number.isFinite(parsed) ? Math.max(0.01, Math.round(parsed * 100) / 100) : 0.01;
                                setProdComponents((prev) => {
                                  const copy = prev.slice();
                                  copy[idx] = { ...copy[idx], cantidad_editable: val };
                                  return copy;
                                });
                              }}
                            />
                            <div className="text-xs text-muted-foreground">{c.unidad || ''}</div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              <div>
                <label className="text-sm">Almacén destino (venta)</label>
                {prodAlmacenes.length === 0 ? (
                  <div className="text-sm text-red-600">No hay almacenes de venta disponibles.</div>
                ) : (
                  <div className="text-sm mt-1">{(prodAlmacenes.find((a) => Number(a.id) === Number(prodSelectedAlmacen))?.nombre) ?? '—'}</div>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setProdModalOpen(false)} className="hover:bg-emerald-50">Cancelar</Button>
              <Button disabled={prodSubmitting} onClick={handleProduceFromLine} className="bg-foreground text-white hover:bg-black">{prodSubmitting ? 'Generando...' : 'Producir'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
