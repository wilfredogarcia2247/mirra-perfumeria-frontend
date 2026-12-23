import React, { useEffect, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { mensajeConDetalles } from '@/lib/utils';
import CasheaPago, { DatosCashea } from './CasheaPago';
import { guardarPagoCasheaPedido, guardarPagoPedido } from '../integrations/api';
// Cobrar primero, producir después (2026-12-21, decisión del dueño): aquí solo se GUARDA el pago.
// El pedido pasa a "2. Producción" y se completa allí (Pedidos.tsx). onSuccess recibe { solo_pago: true }.
import { getBancos, getFormasPago, completarPedidoVenta, completarPedidoAtomico, createPago, getPedidoVenta, getTasaBySimbolo, getTasasCambio, apiFetch, completarOrdenProduccion, getAlmacenes, getPagosByPedido } from '../integrations/api';
// helpers
const normalizeSymbol = (s: any) => s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;

// Borradores de pago guardados en el dispositivo (uno por pedido); se descartan a los 2 días
const PREFIJO_BORRADOR = 'mirra_borrador_pago_';
const VIGENCIA_BORRADOR_MS = 2 * 24 * 60 * 60 * 1000;
function limpiarBorradoresViejos() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(PREFIJO_BORRADOR)) continue;
      try {
        const d = JSON.parse(localStorage.getItem(k) || 'null');
        if (!d || Date.now() - Number(d.guardado) > VIGENCIA_BORRADOR_MS) localStorage.removeItem(k);
      } catch { localStorage.removeItem(k); }
    }
  } catch { /* sin almacenamiento */ }
}

// Pagos registrados de un pedido (el detalle del pedido no los trae: se piden aparte, como en "Ver pagos")
async function pagosRegistrados(pedidoId: number): Promise<any[]> {
  try {
    const r: any = await getPagosByPedido(pedidoId);
    return Array.isArray(r) ? r : (Array.isArray(r?.data) ? r.data : []);
  } catch { return []; }
}

// El servidor responde los errores como {"error":"..."}: mostrar solo el texto
function textoError(e: any, porDefecto = 'Error registrando pago'): string {
  const raw = e?.message ? String(e.message) : '';
  if (!raw) return porDefecto;
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === 'object' && (j.error || j.message)) return mensajeConDetalles(j, String(j.error || j.message));
  } catch { /* no era JSON */ }
  return raw;
}
function extractMonedaFromDetalles(detalles: any) {
  try {
    console.log('PaymentByBank.extractMonedaFromDetalles', { detalles });
  } catch (e) {
    // ignore log error
  }
  if (!detalles) return null;
  try {
    if (typeof detalles === 'string') {
      try { const parsed = JSON.parse(detalles); if (parsed?.moneda) return parsed.moneda; if (parsed?.simbolo) return parsed.simbolo; if (parsed?.symbol) return parsed.symbol; } catch (e) { /* not json */ }
      // fallback: use raw string if looks like a currency code
      return detalles;
    }
    if (typeof detalles === 'object') {
      return detalles?.moneda ?? detalles?.simbolo ?? detalles?.symbol ?? null;
    }
  } catch (e) {
    return null;
  }
  return null;

}

const roundMoney = (value: number) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
};


type Forma = { id: number; nombre: string; detalles?: any };
type Banco = { id: number; nombre: string; formas_pago?: Forma[] };

type Props = {
  pedidoId: number;
  onSuccess?: (data: any) => void;
  onClose?: () => void;
  embedded?: boolean;
  // El pedido cambió sin terminar el pago (p. ej. se quitó el descuento al mayor para pagar con Cashea)
  onPedidoActualizado?: (pedido: any) => void;
};

type PedidoAjuste = {
  id?: number;
  tipo?: string;
  modo?: string;
  valor?: number;
  motivo?: string;
  monto_aplicado?: number;
};

export default function PaymentByBank({ pedidoId, onSuccess, onClose, embedded = false, onPedidoActualizado }: Props) {
  // Guard para evitar crear el mismo pago varias veces desde el cliente
  const inFlightCreates = React.useRef<Set<string>>(new Set());
  const makeClientUid = () => {
    try {
      // @ts-ignore
      if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof (globalThis.crypto as any).randomUUID === 'function') return (globalThis.crypto as any).randomUUID();
      // eslint-disable-next-line no-undef
      if (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function') return (crypto as any).randomUUID();
    } catch (e) {
      // fallback
    }
    return `cu_${Date.now()}_${Math.floor(Math.random() * 1000000)}`;
  };
  const [mounted, setMounted] = useState(false);
  const [bancos, setBancos] = useState<Banco[]>([]);
  const [globalFormas, setGlobalFormas] = useState<Forma[]>([]);
  const [selectedBancoId, setSelectedBancoId] = useState<number | null>(null);
  const [availableFormas, setAvailableFormas] = useState<Forma[]>([]);
  const [selectedFormaId, setSelectedFormaId] = useState<number | null>(null);
  const [monto, setMonto] = useState<string>('');
  const [referencia, setReferencia] = useState<string>('');
  // fecha sólo almacena la parte de fecha (YYYY-MM-DD). La hora se toma automáticamente al enviar.
  const [fecha, setFecha] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<string | null>(null);
  const [tasa, setTasa] = useState<any | null>(null);
  const [converted, setConverted] = useState<string | null>(null);
  const [resolvedMoneda, setResolvedMoneda] = useState<string | null>(null);
  const [resolvedSource, setResolvedSource] = useState<string | null>(null);
  const [candidatesTried, setCandidatesTried] = useState<string[] | null>(null);
  const [bankTasa, setBankTasa] = useState<any | null>(null);
  const [bankCurrencyAmount, setBankCurrencyAmount] = useState<number | null>(null);
  const [bankTasasMap, setBankTasasMap] = useState<Record<number, any>>({});
  const [bankTotalsMap, setBankTotalsMap] = useState<Record<number, number>>({});
  const [payments, setPayments] = useState<Array<any>>([]);
  const [pedidoTotal, setPedidoTotal] = useState<number | null>(null);
  const [pedidoResumen, setPedidoResumen] = useState<{ base: number; descuentos: number; recargos: number; final: number } | null>(null);
  const [pedidoAjustes, setPedidoAjustes] = useState<PedidoAjuste[]>([]);
  const [pedidoData, setPedidoData] = useState<any | null>(null);
  const [paymentMode, setPaymentMode] = useState<'single' | 'multiple' | 'cashea'>('single');
  // Motivos por los que no se pudo producir algún perfume (los da el servidor, con nombres)
  const erroresProduccion = React.useRef<string[]>([]);
  // ---- Borrador: lo escrito se guarda en este dispositivo y se recupera al volver a este pedido ----
  const CLAVE_BORRADOR = `${PREFIJO_BORRADOR}${pedidoId}`;
  const [borradorRecuperado, setBorradorRecuperado] = useState(false);
  const formaPendiente = React.useRef<number | null>(null);
  const pagoTerminado = React.useRef(false);
  const borrarBorrador = () => { try { localStorage.removeItem(CLAVE_BORRADOR); } catch { /* sin almacenamiento */ } };
  // Al registrar el pago con éxito se borra el borrador
  const exito = (d: any) => { pagoTerminado.current = true; borrarBorrador(); if (onSuccess) onSuccess(d); };
  const avisoPendientes = () => (erroresProduccion.current.length > 0
    ? erroresProduccion.current.join(' · ')
    : 'Hay perfumes de este pedido sin producir. Revisa sus órdenes de producción antes de completar el pedido.');
  const [showSuccess, setShowSuccess] = useState(false);
  const [showAside, setShowAside] = useState<boolean>(true);
  const [showAllPayments, setShowAllPayments] = useState<boolean>(false);

  useEffect(() => {
    // activar animación de entrada
    setMounted(true);
    async function load() {
      try {
        // Cargar formas y bancos en paralelo
        const [bResp, fResp] = await Promise.all([getBancos(), getFormasPago()]);
        const formasList = Array.isArray(fResp) ? fResp : (fResp?.data || []);
        // Normalizar formas globales a {id, nombre}
        const formasNorm = formasList.map((x: any) => ({ id: Number(x.id), nombre: x.nombre ?? x.name }));

        const bancosList = Array.isArray(bResp) ? bResp : (bResp?.data || []);
        // Normalizar cada banco.formas_pago para que siempre sea array de objetos {id,nombre,detalles}
        const bancosNorm = bancosList.map((bank: any) => {
          const raw = Array.isArray(bank.formas_pago) ? bank.formas_pago : [];
          const formas = raw.map((fp: any) => {
            if (fp === null || fp === undefined) return null;
            if (typeof fp === 'number' || typeof fp === 'string') {
              const id = Number(fp);
              const gf = formasNorm.find((g: any) => Number(g.id) === id);
              return { id, nombre: gf?.nombre ?? `Forma ${id}`, detalles: undefined };
            }
            if (typeof fp === 'object') {
              const id = fp.id ?? fp.forma_pago_id ?? fp.formaId ?? null;
              const nombre = fp.nombre ?? fp.name ?? (id ? (formasNorm.find((g: any) => Number(g.id) === Number(id))?.nombre) : undefined) ?? String(fp.nombre ?? fp.name ?? id ?? '');
              const detalles = fp.detalles ?? fp.data ?? null;
              return { id: id !== null ? Number(id) : undefined, nombre, detalles };
            }
            return null;
          }).filter(Boolean);
          return { ...bank, formas_pago: formas };
        });

        setGlobalFormas(formasNorm);
        setBancos(bancosNorm);
      } catch (e: any) {
        console.error('Error loading bancos/formas', e);
        setErrors('Error cargando bancos o formas de pago');
      }
    }
    load();
  }, []);

  useEffect(() => {
    console.log('PaymentByBank.useEffect2.start', { pedidoId });
    // Cargar datos del pedido para obtener total y validar sumas
    async function loadPedido() {
      if (!pedidoId) return;
      try {
        console.log('PaymentByBank.loadPedido.start', { pedidoId });
        const p = await getPedidoVenta(pedidoId);
        setPedidoData(p);
        const totalFinalRaw = Number(p?.total_final ?? p?.total ?? p?.monto_total ?? p?.total_pedido ?? 0);
        const totalBaseRaw = Number(p?.total_base ?? totalFinalRaw);
        const totalDescRaw = Number(p?.total_descuentos ?? 0);
        const totalRecRaw = Number(p?.total_recargos ?? 0);
        const finalRounded = Number.isFinite(totalFinalRaw) ? roundMoney(totalFinalRaw) : null;
        setPedidoTotal(finalRounded);
        setPedidoResumen({
          base: roundMoney(Number.isFinite(totalBaseRaw) ? totalBaseRaw : 0),
          descuentos: roundMoney(Number.isFinite(totalDescRaw) ? totalDescRaw : 0),
          recargos: roundMoney(Number.isFinite(totalRecRaw) ? totalRecRaw : 0),
          final: finalRounded ?? roundMoney((Number.isFinite(totalBaseRaw) ? totalBaseRaw : 0) - (Number.isFinite(totalDescRaw) ? totalDescRaw : 0) + (Number.isFinite(totalRecRaw) ? totalRecRaw : 0)),
        });
        const ajustesList = Array.isArray(p?.ajustes)
          ? p.ajustes.map((aj: any) => ({
              id: aj?.id,
              tipo: aj?.tipo,
              modo: aj?.modo,
              valor: Number(aj?.valor ?? 0),
              motivo: aj?.motivo ?? '',
              monto_aplicado: Number(aj?.monto_aplicado ?? 0),
            }))
          : [];
        setPedidoAjustes(ajustesList);
        // Si el pedido ya tiene pagos registrados, mapearlos al estado de pagos para mostrarlos y tomarlos en cuenta
        try {
          let rawPagos = p?.pagos || p?.pagos_venta || p?.pagosVenta || p?.payments || [];
          // El detalle del pedido no trae sus pagos: pedirlos aparte (con su equivalente en $ ya calculado)
          if (!Array.isArray(rawPagos) || rawPagos.length === 0) {
            try {
              const rp: any = await getPagosByPedido(pedidoId);
              rawPagos = Array.isArray(rp) ? rp : (rp?.data || []);
            } catch { rawPagos = []; }
          }
          rawPagos = (rawPagos || []).filter((pay: any) => Number(pay?.monto ?? pay?.amount ?? 0) > 0);
          if (Array.isArray(rawPagos) && rawPagos.length > 0) {
            const mapped = rawPagos.map((pay: any) => {
              const monto = Number(pay?.monto ?? pay?.amount ?? 0);
              const forma_pago_id = pay?.forma_pago_id ?? pay?.formaId ?? pay?.forma_pago?.id ?? null;
              const banco_id = pay?.banco_id ?? pay?.bancoId ?? pay?.banco?.id ?? null;
              const referencia = pay?.referencia ?? pay?.ref ?? '';
              const fecha_transaccion = pay?.fecha_transaccion ?? pay?.created_at ?? pay?.createdAt ?? null;
              // intentar calcular equivalencia si el pago trae información de tasa o el pedido tiene tasa
              // El servidor ya manda el equivalente en $ de cada pago (con su moneda y su tasa)
              const usdServidor = pay?.monto_usd != null && Number.isFinite(Number(pay.monto_usd)) ? Number(pay.monto_usd) : null;
              let equivalencia: number | null = usdServidor;
              if (usdServidor === null) try {
                const tval = pay?.tasa_monto ?? pay?.tasa?.monto ?? p?.tasa_cambio_monto ?? p?.tasa?.monto ?? null;
                const tn = typeof tval === 'number' ? tval : (tval ? Number(String(tval).replace(',', '.')) : null);
                if (Number.isFinite(monto) && Number.isFinite(tn) && tn !== 0) {
                  equivalencia = Number((monto / tn).toFixed(2));
                }
              } catch (e) {
                equivalencia = null;
              }
              return {
                id: pay?.id ?? null,
                forma_pago_id,
                banco_id,
                monto: Number.isFinite(monto) ? monto : 0,
                referencia,
                fecha_transaccion,
                equivalencia,
                forma_nombre: pay?.forma_nombre ?? getFormaNameById(forma_pago_id),
                banco_nombre: pay?.banco_nombre ?? getBancoNameById(banco_id),
                existing: true,
              };
            });
            // Añadir los pagos existentes antes de cualquier pago nuevo
            setPayments((cur) => [...mapped, ...cur]);
            // Ya pagó una parte (p. ej. se agregó un perfume después de pagar): abrir en "Varios pagos"
            // para ver lo pagado y cobrar solo la diferencia
            if (mapped.length > 0) setPaymentMode((m) => (m === 'cashea' ? m : 'multiple'));
          }
        } catch (e) {
          // ignore mapping errors
        }
      } catch (e) {
        // no bloquear si falla
        console.warn('No se pudo cargar pedido', e);
        setPedidoTotal(null);
        setPedidoResumen(null);
        setPedidoAjustes([]);
      }
    }
    loadPedido();
  }, [pedidoId]);

  // Helper: comprobar si el pedido tiene líneas pendientes por producir
  // `fresco`: pedido recién traído del servidor (la copia de la ventana puede no tener las órdenes nuevas)
  async function pedidoHasPendingProduction(id: number, fresco?: any) {
    try {
      try {
        console.log('PaymentByBank.pedidoHasPendingProduction.start', { id });
      } catch (e) {
        // ignore log
      }
      // Optimización: usar pedidoData si ya lo tenemos cargado
      const p = fresco ?? (pedidoData && Number(pedidoData.id) === Number(id) ? pedidoData : await getPedidoVenta(id));
      const prods = Array.isArray(p?.productos) ? p.productos : (Array.isArray(p?.lineas) ? p.lineas : []);

      const linesToCheck = (prods || []).filter(it => {
        const orderId = Number(it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? 0) || 0;
        const fid = Number(it?.formula_id ?? it?.formulaId ?? it?.formula?.id ?? 0) || 0;
        const created = (it?.produccion_creada === true) || Boolean(it?.orden_produccion_id ?? it?.orden_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId);
        const hasComps = Array.isArray(it?.componentes) && it.componentes.length > 0;

        // Si hay fórmula sin orden creada -> pendiente
        if (fid && fid > 0 && !created && !orderId) return true;
        // Si no hay componentes visibles (se mostraría botón Producir) y no hay orden/producción creada -> pendiente
        if (!hasComps && !created && !orderId) return true;

        return orderId > 0;
      });

      // Si detectamos lines sin orderId pero que requieren producción, ya es true
      if (linesToCheck.some(it => {
        const orderId = Number(it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? 0) || 0;
        return orderId === 0;
      })) return true;

      // Comprobar las órdenes existentes en paralelo
      if (linesToCheck.length > 0) {
        const results = await Promise.all(linesToCheck.map(async (it) => {
          const orderId = Number(it?.orden_id ?? it?.orden_produccion_id ?? it?.ordenes_produccion_id ?? it?.produccion_id ?? it?.produccionId ?? 0) || 0;
          try {
            // Solo esa orden (nunca la lista completa de órdenes)
            const od: any = await apiFetch(`/ordenes-produccion/${orderId}`);
            const ordObj = od?.orden ?? od ?? {};
            const estadoRaw = String(ordObj?.estado ?? ordObj?.status ?? ordObj?.estado_nombre ?? '').toLowerCase();
            const completedFlag = Boolean(ordObj?.completada === true || ordObj?.finalizada === true || ordObj?.cerrada === true || ordObj?.completed === true || ordObj?.finished === true);
            if (completedFlag) return false;
            if (estadoRaw && (estadoRaw.includes('completado') || estadoRaw.includes('completada') || estadoRaw.includes('cerrad') || estadoRaw.includes('done') || estadoRaw.includes('finished'))) {
              return false;
            }
            return true;
          } catch (e) {
            return true;
          }
        }));
        if (results.some(r => r === true)) return true;
      }
    } catch (e) {
      console.debug('pedidoHasPendingProduction error', e);
    }
    return false;
  }

  // Intentar completar automáticamente órdenes de producción asociadas a un pedido.
  async function tryAutoCompleteOrdersForPedido(id: number) {
    erroresProduccion.current = [];
    try {
      try {
        console.log('PaymentByBank.tryAutoCompleteOrdersForPedido.start', { id });
      } catch (e) {
        // ignore log
      }
      let ordResp: any = null;
      try {
        ordResp = await apiFetch(`/ordenes-produccion/detailed?pedido_id=${encodeURIComponent(String(id))}`);
      } catch (e) {
        try { ordResp = await apiFetch(`/ordenes-produccion?pedido_id=${encodeURIComponent(String(id))}`); } catch (e2) { ordResp = null; }
      }
      const ordList = Array.isArray(ordResp) ? ordResp : (ordResp?.data || []);
      if (Array.isArray(ordList) && ordList.length > 0) {
        // Optimización: Obtener almacenes una sola vez para todas las órdenes
        let commonAlmacenId: number | null = null;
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
          if (venta && venta.id) commonAlmacenId = Number(venta.id);
        } catch (e) { /* ignore */ }

        // Procesar órdenes en paralelo
        await Promise.all(ordList.map(async (o) => {
          const oid = Number(o?.orden?.id ?? o?.id ?? o?.orden_id ?? null);
          const estado = String(o?.orden?.estado ?? o?.estado ?? '').toLowerCase();
          const completedFlag = Boolean(o?.orden?.completada === true || o?.orden?.finalizada === true || o?.orden?.cerrada === true || o?.orden?.completed === true || o?.orden?.finished === true || o?.completada === true || o?.finalizada === true || o?.cerrada === true || o?.completed === true || o?.finished === true);

          if (Number.isFinite(oid) && oid > 0 && !completedFlag && !(estado && (estado.includes('completado') || estado.includes('completada') || estado.includes('cerrad') || estado.includes('done') || estado.includes('finished')))) {
            let almacenId = Number(o?.orden?.almacen_venta_id ?? o?.almacen_venta_id ?? null) || commonAlmacenId;
            if (almacenId) {
              try {
                console.log('🏭 Completando orden de producción:', oid, '| almacen_venta_id:', almacenId);
                await completarOrdenProduccion(oid, almacenId);
                console.log('✅ Orden de producción completada:', oid);
              } catch (eOrd: any) {
                console.warn(`⚠️ No se pudo completar orden ${oid}:`, eOrd?.message || eOrd);
                const motivo = textoError(eOrd, '');
                if (motivo && !erroresProduccion.current.includes(motivo)) erroresProduccion.current.push(motivo);
              }
            } else {
              console.warn('⚠️ No se pudo determinar almacen_venta_id para orden:', oid);
            }
          }
        }));
      }
      return true;
    } catch (e) {
      console.debug('tryAutoCompleteOrdersForPedido error', e);
      return true;
    }
  }


  // Crear órdenes faltantes para un pedido (líneas con fórmula pero sin orden creada)
  async function createMissingOrdersForPedido(id: number, fresco?: any) {
    try {
      try {
        console.log('PaymentByBank.createMissingOrdersForPedido.start', { id });
      } catch (e) {
        // ignore log
      }
      const p = fresco ?? (pedidoData && Number(pedidoData.id) === Number(id) ? pedidoData : await getPedidoVenta(id));
      const prods = Array.isArray(p?.productos) ? p.productos : (Array.isArray(p?.lineas) ? p.lineas : []);
      const missing = (prods || []).filter((it: any) => {
        const fid = Number(it?.formula_id ?? it?.formulaId ?? it?.formula?.id ?? 0) || 0;
        const created = (it?.produccion_creada === true) || Boolean(it?.orden_produccion_id ?? it?.orden_id ?? it?.ordenes_produccion_id ?? it?.ordenes);
        return fid && fid > 0 && !created;
      });
      if (missing.length === 0) return;

      // Crear órdenes faltantes en paralelo
      await Promise.all(missing.map(async (line) => {
        try {
          if (id && line?.id) {
            try {
              await apiFetch(`/pedidos-venta/${id}/lineas/${line.id}/ordenes-produccion`, { method: 'POST' });
            } catch (eLine) {
              const payload: any = {
                producto_terminado_id: Number(line?.producto_id ?? line?.producto?.id ?? line?.producto_terminado_id ?? 0) || undefined,
                cantidad: Number(line?.cantidad ?? line?.qty ?? 0) || 0,
                formula_id: Number(line?.formula_id ?? line?.formula?.id ?? 0) || undefined,
                estado: 'Pendiente',
                // Ligada al pedido: para completarlo, el servidor exige la producción de ESE pedido
                pedido_venta_id: Number(id),
              };
              await apiFetch('/ordenes-produccion', { method: 'POST', body: JSON.stringify(payload) });
            }
          } else {
            const payload: any = {
              producto_terminado_id: Number(line?.producto_id ?? line?.producto?.id ?? line?.producto_terminado_id ?? 0) || undefined,
              cantidad: Number(line?.cantidad ?? line?.qty ?? 0) || 0,
              formula_id: Number(line?.formula_id ?? line?.formula?.id ?? 0) || undefined,
              estado: 'Pendiente'
            };
            await apiFetch('/ordenes-produccion', { method: 'POST', body: JSON.stringify(payload) });
          }
        } catch (err) {
          console.error('Error creando orden faltante para pedido', id, err);
        }
      }));
    } catch (e) {
      console.debug('createMissingOrdersForPedido error', e);
      throw e;
    }
  }

  useEffect(() => {
    // Cuando cambia banco seleccionado, actualizar formas disponibles
    const banco = bancos.find((x) => x.id === selectedBancoId) as Banco | undefined;
    if (banco) {
      // Normalizar: si formas_pago no viene, fallback a globalFormas
      const formas = Array.isArray(banco.formas_pago) && banco.formas_pago.length > 0 ? banco.formas_pago : globalFormas;
      setAvailableFormas(formas as Forma[]);
      // Preseleccionar primera forma si existe
      if (formas && formas.length > 0) setSelectedFormaId(formas[0].id);
      else setSelectedFormaId(null);
    } else {
      setAvailableFormas([]);
      setSelectedFormaId(null);
      setTasa(null);
      setConverted(null);
    }
  }, [selectedBancoId, bancos, globalFormas]);

  // Borrador: recuperar lo que se había escrito para este pedido
  useEffect(() => {
    limpiarBorradoresViejos();
    try {
      const d = JSON.parse(localStorage.getItem(CLAVE_BORRADOR) || 'null');
      if (!d || d.v !== 1) return;
      if (d.modo === 'single' || d.modo === 'multiple') setPaymentMode(d.modo);
      if (d.bancoId != null) setSelectedBancoId(Number(d.bancoId));
      formaPendiente.current = d.formaId != null ? Number(d.formaId) : null;
      setMonto(d.monto || '');
      setReferencia(d.referencia || '');
      setFecha(d.fecha || '');
      if (Array.isArray(d.pagosNuevos) && d.pagosNuevos.length > 0) setPayments((cur) => [...cur, ...d.pagosNuevos]);
      setBorradorRecuperado(true);
    } catch { /* borrador dañado o sin almacenamiento */ }
  }, [pedidoId]); // eslint-disable-line react-hooks/exhaustive-deps

  // La forma de pago del borrador se aplica cuando el banco ya cargó sus formas
  useEffect(() => {
    const id = formaPendiente.current;
    if (id != null && availableFormas.some((f) => Number(f.id) === id)) {
      setSelectedFormaId(id);
      formaPendiente.current = null;
    }
  }, [availableFormas]);

  // Borrador: guardar lo que se escribe (medio segundo después del último cambio)
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (pagoTerminado.current) return;
      try {
        const pagosNuevos = payments.filter((p) => !p?.existing && !p?.id);
        const vacio = paymentMode === 'single' && !selectedBancoId && !monto && !referencia && !fecha && pagosNuevos.length === 0;
        if (vacio) { borrarBorrador(); return; }
        localStorage.setItem(CLAVE_BORRADOR, JSON.stringify({
          v: 1, guardado: Date.now(), modo: paymentMode, bancoId: selectedBancoId, formaId: selectedFormaId,
          monto, referencia, fecha, pagosNuevos,
        }));
      } catch { /* sin almacenamiento */ }
    }, 500);
    return () => window.clearTimeout(t);
  }, [paymentMode, selectedBancoId, selectedFormaId, monto, referencia, fecha, payments]); // eslint-disable-line react-hooks/exhaustive-deps

  function descartarBorrador() {
    borrarBorrador();
    setBorradorRecuperado(false);
    setPaymentMode('single');
    setSelectedBancoId(null);
    setMonto('');
    setReferencia('');
    setFecha('');
    setPayments((cur) => cur.filter((p) => p?.existing || p?.id));
  }

  useEffect(() => {
    // Cuando cambia banco/forma (su moneda), obtener la tasa. NO depende de monto.
    const banco = bancos.find((x) => x.id === selectedBancoId) as any | undefined;
    const formaSeleccionada = availableFormas.find((f) => f.id === selectedFormaId) as any | undefined;

    async function loadTasa() {
      // No limpiar tasa inmediatamente para evitar parpadeo al cambiar monto (aunque monto ya no es dep)
      // Solo limpiar si cambiamos de banco/forma explícitamente y queremos feedback de carga, 
      // pero mejor dejar el valor anterior hasta que llegue el nuevo o se determine que no hay.

      try {
        // Priorizar moneda definida en la forma (detalles) si existe; sino usar la moneda del banco
        let moneda: string | undefined | null = null;
        // detalles puede ser objeto o string JSON
        const detalles = formaSeleccionada?.detalles;
        if (detalles) {
          if (typeof detalles === 'string') {
            try {
              const parsed = JSON.parse(detalles);
              moneda = parsed?.moneda ?? parsed?.simbolo ?? parsed?.symbol ?? null;
            } catch (err) {
              // no es JSON, intentar buscar patrón simple
              moneda = detalles;
            }
          } else if (typeof detalles === 'object') {
            moneda = detalles?.moneda ?? detalles?.simbolo ?? detalles?.symbol ?? null;
          }
        }
        if (!moneda) {
          moneda = banco?.moneda ?? banco?.moneda?.toString?.();
        }
        if (!moneda) {
          setTasa(null);
          setResolvedMoneda(null);
          return;
        }
        moneda = String(moneda).trim();
        setResolvedMoneda(moneda);

        // Detectar si es USD para forzar tasa 1 (base del sistema es USD)
        const isUsd = /USD|USDT|USDC|DOLAR|US\$/.test(String(moneda).toUpperCase().replace(/[^A-Z0-9]/g, ''));
        if (isUsd) {
          const t = { monto: 1, simbolo: 'USD' };
          setTasa(t);
          setResolvedSource('direct');
          return;
        }
        // Preparar candidatos a símbolo: original, upper, sin caracteres, y mapeos comunes
        const candidates = [] as string[];
        if (moneda) candidates.push(moneda);
        try { candidates.push(moneda.toUpperCase()); } catch (e) { }
        try { candidates.push(String(moneda).replace(/[^A-Za-z]/g, '').toUpperCase()); } catch (e) { }
        // heurísticos simples para monedas locales (ej. 'bs', 'bol')
        if (/bs|bol/i.test(moneda)) candidates.push('VES');
        if (/vef/i.test(moneda)) candidates.push('VEF');
        if (/usd/i.test(moneda)) candidates.push('USD');

        let found: any = null;
        let foundSym: string | null = null;
        const tried: string[] = [];
        for (const c of candidates) {
          if (!c) continue;
          tried.push(c);
          const t = await getTasaBySimbolo(c);
          if (t) {
            // Verificar que la tasa encontrada corresponde al símbolo buscado
            const foundSymbol = String(t.simbolo ?? t.simbol ?? t.symbol ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            const candidateClean = String(c || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            if (foundSymbol && candidateClean && (foundSymbol === candidateClean || foundSymbol.includes(candidateClean) || candidateClean.includes(foundSymbol))) {
              found = t;
              foundSym = t.simbolo ?? c;
              break;
            }
            // Si la tasa no coincide estrictamente con el candidato, ignorar y continuar buscando
          }
        }
        // Si no encontramos con los candidatos directos, intentar un match difuso contra la lista de tasas
        if (!found) {
          try {
            const all = await getTasasCambio();
            const list = Array.isArray(all) ? all : (all?.data || []);
            const clean = (s: any) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            const target = clean(moneda);
            for (const t of list) {
              const s = clean(t.simbolo ?? t.simbol ?? t.symbol ?? '');
              tried.push(String(t.simbolo ?? ''));
              if (!s) continue;
              if (s.includes(target) || target.includes(s)) {
                found = t;
                foundSym = t.simbolo ?? String(t.simbolo ?? '');
                break;
              }
            }
          } catch (e) {
            // ignore
          }
        }
        setCandidatesTried(tried);
        setTasa(found);
        if (foundSym) {
          setResolvedMoneda(foundSym);
          setResolvedSource(foundSym === moneda ? 'direct' : 'alias');
        } else {
          setResolvedSource(found ? 'fuzzy' : 'none');
        }
      } catch (e) {
        console.warn('No se pudo obtener tasa para banco/forma', e);
      }
    }
    loadTasa();
  }, [selectedBancoId, bancos, selectedFormaId, availableFormas]);

  // Effect separado para calcular conversión cuando cambia monto o tasa
  useEffect(() => {
    const m = Number(String(monto || '').replace(',', '.'));
    if (tasa && Number.isFinite(m) && m > 0 && typeof tasa.monto === 'number') {
      // mostrar conversión aproximada: monto * tasa.monto
      const conv = (m * Number(tasa.monto));
      setConverted(`${tasa.simbolo ?? resolvedMoneda ?? 'USD'} ${conv.toFixed(2)}`);
    } else {
      setConverted(null);
    }
  }, [monto, tasa, resolvedMoneda]);

  // Calcular referencia en la moneda del banco (si tiene moneda propia distinta)
  useEffect(() => {
    async function computeBankCurrencyReference() {
      setBankTasa(null);
      setBankCurrencyAmount(null);
      try {
        const banco = bancos.find((b) => b.id === selectedBancoId) as any | undefined;
        if (!banco || !banco.moneda) return;
        // evitar si no hay tasa principal resuelta
        if (!tasa || typeof tasa.monto !== 'number') return;
        const bancoMoneda = String(banco.moneda).trim();
        if (!bancoMoneda) return;
        // intentar obtener la tasa para la moneda del banco
        let tbank: any = null;
        try {
          tbank = await getTasaBySimbolo(bancoMoneda);
        } catch (err) {
          // ignore
        }
        if (!tbank) {
          try {
            const all = await getTasasCambio();
            const list = Array.isArray(all) ? all : (all?.data || []);
            const clean = (s: any) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            const target = clean(bancoMoneda);
            for (const it of list) {
              const s = clean(it.simbolo ?? it.simbol ?? it.symbol ?? '');
              if (!s) continue;
              if (s.includes(target) || target.includes(s)) {
                tbank = it;
                break;
              }
            }
          } catch (err) {
            // ignore
          }
        }
        if (!tbank || typeof tbank.monto !== 'number') return;
        setBankTasa(tbank);
        // si conocemos el restante, calcular cuánto sería en la moneda del banco
        if (pedidoTotal !== null) {
          const paymentsEquivalenciaSumLocal = payments.reduce((s, p) => s + (Number(p.equivalencia || 0)), 0);
          const remainingLocal = Math.max(0, Number((pedidoTotal - paymentsEquivalenciaSumLocal).toFixed(2)));
          if (remainingLocal > 0.001) {
            // Convertir: remaining (equiv. en moneda base) * tasa.monto (moneda tasa) -> cantidad en tasa currency
            // Luego ajustar entre tasa.monto y tbank.monto para obtener la cantidad en moneda del banco
            const amountInTasaCurrency = Number(tasa.monto) * remainingLocal;
            const bankAmount = Number((amountInTasaCurrency / Number(tbank.monto)).toFixed(2));
            setBankCurrencyAmount(bankAmount);
          }
        }
      } catch (e) {
        // ignore
      }
    }
    computeBankCurrencyReference();
  }, [selectedBancoId, bancos, tasa, pedidoTotal, payments]);

  // Cargar tasas para cada banco y calcular cuanto sería el total del pedido en la moneda de cada banco
  useEffect(() => {
    async function loadBankTasas() {
      try {
        const all = await getTasasCambio();
        const list = Array.isArray(all) ? all : (all?.data || []);
        const clean = (s: any) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const map: Record<number, any> = {};
        const totals: Record<number, number> = {};
        for (const b of bancos) {
          try {
            // banco may or may not include moneda; try to read common keys safely
            const bm = String((b as any)?.moneda ?? (b as any)?.currency ?? (b as any)?.moneda_iso ?? '').trim();
            if (!bm) continue;
            const target = clean(bm);
            let found: any = null;
            for (const t of list) {
              const s = clean(t.simbolo ?? t.simbol ?? t.symbol ?? '');
              if (!s) continue;
              if (s === target || s.includes(target) || target.includes(s)) {
                found = t;
                break;
              }
            }
            if (!found) {
              // intentar getTasaBySimbolo por si hay coincidencia directa aparte
              try { found = await getTasaBySimbolo(bm); } catch (err) { }
            }
            if (found) {
              map[b.id] = found;
              if (pedidoTotal !== null && typeof found.monto === 'number') {
                totals[b.id] = Number((pedidoTotal * Number(found.monto)).toFixed(2));
              }
            }
          } catch (err) {
            // ignore per bank
          }
        }
        setBankTasasMap(map);
        setBankTotalsMap(totals);
      } catch (e) {
        // ignore
      }
    }
    loadBankTasas();
  }, [bancos, pedidoTotal]);

  function validate(): boolean {
    try {
      console.log('PaymentByBank.validate.start', { selectedFormaId, monto, selectedBancoId, referencia });
    } catch (e) {
      // ignore log
    }
    setErrors(null);
    const m = Number(String(monto).replace(',', '.'));
    if (!selectedFormaId) {
      setErrors('Seleccione una forma de pago válida.');
      return false;
    }
    if (!Number.isFinite(m) || m <= 0) {
      setErrors('El monto debe ser un número mayor que 0.');
      return false;
    }
    // si la forma es Transferencia y no hay banco seleccionado -> error
    const forma = availableFormas.find((f) => f.id === selectedFormaId);
    const formaNombre = (forma?.nombre || '').toLowerCase();
    if (formaNombre.includes('transfer') || formaNombre.includes('transferencia')) {
      if (!selectedBancoId) {
        setErrors('Seleccione un banco para esta forma de pago.');
        return false;
      }
    }
    // Referencia: sólo es opcional si la forma es Efectivo
    const isEfectivo = formaNombre.includes('efect') || formaNombre.includes('efectivo');
    if (!isEfectivo) {
      if (!referencia || String(referencia).trim() === '') {
        setErrors('Referencia requerida para esta forma de pago');
        return false;
      }
    }
    return true;
  }

  function validateForAdd(): boolean {
    try {
      console.log('PaymentByBank.validateForAdd.start', { selectedFormaId, monto, selectedBancoId, referencia });
    } catch (e) {
      // ignore log
    }
    // Similar a validate pero no requiere referencia si se va a acumular pagos (mantenemos la misma regla)
    setErrors(null);
    const m = Number(String(monto).replace(',', '.'));
    if (!selectedFormaId) {
      setErrors('Seleccione una forma de pago válida.');
      return false;
    }
    if (!Number.isFinite(m) || m <= 0) {
      setErrors('El monto debe ser un número mayor que 0.');
      return false;
    }
    const forma = availableFormas.find((f) => f.id === selectedFormaId);
    const nombre = (forma?.nombre || '').toLowerCase();
    const isEfectivo = nombre.includes('efect') || nombre.includes('efectivo');
    if (!isEfectivo) {
      if (!referencia || String(referencia).trim() === '') {
        setErrors('Referencia requerida para esta forma de pago');
        return false;
      }
    }
    // Si la forma exige banco, verificar que haya banco seleccionado
    if (nombre.includes('transfer') || nombre.includes('transferencia') || nombre.includes('pago movil') || nombre.includes('pago móvil') || nombre.includes('zelle') || nombre.includes('spei')) {
      if (!selectedBancoId) {
        setErrors('Seleccione un banco para esta forma de pago.');
        return false;
      }
    }
    return true;
  }

  async function checkTasaForBanco(bancoId?: number | null) {
    try {
      try {
        console.log('PaymentByBank.checkTasaForBanco.start', { bancoId });
      } catch (e) {
        // ignore log
      }
      if (!bancoId) return true; // no banco -> backend puede fallback
      const banco = bancos.find((b) => b.id === bancoId) as any | undefined;
      const moneda = banco?.moneda ?? banco?.currency ?? null;
      if (!moneda) {
        // permitir, backend hará fallback; avisar al usuario
        return window.confirm('El banco seleccionado no tiene moneda configurada. Continuar sin comprobar tasa?');
      }
      // Intentar obtener tasa por símbolo
      const t = await getTasaBySimbolo(String(moneda));
      if (t && Number.isFinite(Number(t.monto)) && Number(t.monto) > 0) return true;
      // Buscar difuso en listado
      try {
        const all = await getTasasCambio();
        const list = Array.isArray(all) ? all : (all?.data || []);
        const clean = (s: any) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const target = clean(moneda);
        for (const it of list) {
          const s = clean(it.simbolo ?? it.simbol ?? it.symbol ?? '');
          if (!s) continue;
          if (s === target || s.includes(target) || target.includes(s)) {
            if (Number.isFinite(Number(it.monto)) && Number(it.monto) > 0) return true;
          }
        }
      } catch (e) {
        // ignore
      }
      // No hay tasa válida
      return window.confirm(`No hay tasa activa para la moneda ${moneda}. ¿Desea continuar igual?`);
    } catch (e) {
      return window.confirm('No se pudo comprobar la tasa del banco. ¿Desea continuar?');
    }
  }

  async function handleAddPayment() {
    try {
      console.log('PaymentByBank.handleAddPayment.start', {
        selectedFormaId,
        selectedBancoId,
        monto,
        referencia,
        fecha,
        resolvedMoneda,
      });
    } catch (e) {
      // ignore log
    }
    if (!validateForAdd()) return;
    // comprobar tasa del banco si aplica
    if (selectedBancoId) {
      const ok = await checkTasaForBanco(selectedBancoId);
      if (!ok) return;
    }
    // construir pago parcial y añadir a la lista
    const pago: any = {
      forma_pago_id: selectedFormaId,
      monto: Number(String(monto).replace(',', '.')),
      client_uid: makeClientUid(),
    };
    if (selectedBancoId) pago.banco_id = selectedBancoId;
    if (referencia) pago.referencia = referencia;
    // Fecha: usar la misma lógica que en submit
    if (fecha) {
      try {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const ss = String(now.getSeconds()).padStart(2, '0');
        const iso = new Date(`${fecha}T${hh}:${mm}:${ss}`);
        pago.fecha_transaccion = iso.toISOString();
      } catch (err) {
        pago.fecha_transaccion = new Date().toISOString();
      }
    } else {
      pago.fecha_transaccion = new Date().toISOString();
    }

    // calcular equivalencia usando la tasa actual (monto / tasa.monto)
    // calcular equivalencia usando la tasa actual (monto / tasa.monto)
    try {
      // Priorizar moneda definida en la forma (detalles), luego resolvedMoneda (UI), luego banco
      const formaSel = availableFormas.find((f) => Number(f.id) === Number(selectedFormaId));
      let monedaDetected = extractMonedaFromDetalles(formaSel?.detalles) || null;
      if (!monedaDetected && resolvedMoneda) {
        monedaDetected = resolvedMoneda;
      }
      if (!monedaDetected && selectedBancoId) {
        const bancoObj = bancos.find((b) => b.id === selectedBancoId) as any | undefined;
        monedaDetected = bancoObj?.moneda ?? bancoObj?.currency ?? null;
      }
      const monedaClean = normalizeSymbol(monedaDetected);
      // intentar obtener tasa por símbolo detectado
      let tasaObj: any = null;
      if (monedaClean) {
        try { tasaObj = await getTasaBySimbolo(monedaClean); } catch (e) { tasaObj = null; }
      }
      // Preferir la tasa seleccionada en el UI (`tasa`) cuando esté disponible, sino usar la tasa detectada por símbolo
      const t = (tasa && Number.isFinite(Number(tasa.monto))) ? Number(tasa.monto) : (tasaObj && Number.isFinite(Number(tasaObj.monto)) ? Number(tasaObj.monto) : (tasa && tasa.monto ? Number(String(tasa.monto).replace(',', '.')) : NaN));
      const m = Number(String(pago.monto || '').replace(',', '.'));
      if (Number.isFinite(m) && Number.isFinite(t) && t !== 0) {
        pago.equivalencia = Number((m / t).toFixed(2));
      } else {
        pago.equivalencia = null;
      }
      // adjuntar tasa y simbolo detectados
      pago.tasa = tasaObj?.monto ? Number(tasaObj.monto) : (tasa && tasa.monto ? Number(tasa.monto) : pago.tasa ?? null);
      pago.tasa_simbolo = normalizeSymbol(tasaObj?.simbolo ?? tasa?.simbolo ?? monedaClean ?? null);
      if (pago.tasa !== null && pago.tasa !== undefined) pago.tasa_monto = pago.tasa;
      pago.moneda = monedaClean;
      // Adjuntar información de tasa usada para este pago (importante: enviar al backend)
      try {
        const normalizeSymbol = (s: any) => s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
        pago.tasa = tasa && (typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa?.monto ? Number(String(tasa.monto).replace(',', '.')) : null));
        pago.tasa_simbolo = normalizeSymbol(tasa?.simbolo ?? resolvedMoneda ?? null);
        // compatibilidad con campos alternativos que el backend pueda leer
        if (pago.tasa !== null && pago.tasa !== undefined) pago.tasa_monto = pago.tasa;
      } catch (e) {
        // ignore
      }
    } catch (e) {
      // ignore outer computation errors
    }
    try {
      // Añadir la moneda detectada para este pago (si aún no está definida).
      // No sobrescribir una moneda ya determinada arriba (priorizamos detalles/resolvedMoneda).
      if (!pago.moneda) {
        const bancoObj = bancos.find((b) => b.id === selectedBancoId) as any | undefined;
        pago.moneda = bancoObj?.moneda ? String(bancoObj.moneda).toUpperCase().replace(/[^A-Z0-9]/g, '') : (resolvedMoneda ? String(resolvedMoneda).toUpperCase().replace(/[^A-Z0-9]/g, '') : null);
      }
    } catch (e) {
      // ignore
    }

    // persistir nombre de forma y banco para evitar confusiones si el usuario cambia selección luego
    pago.forma_nombre = getFormaNameById(selectedFormaId);
    pago.banco_nombre = getBancoNameById(selectedBancoId);
    setPayments((p) => [...p, pago]);
    // limpiar campos para siguiente pago: empezar desde cero (banco, forma, monto, referencia, fecha)
    setMonto('');
    setReferencia('');
    setFecha('');
    // resetear selección de banco/forma para que el siguiente pago se rellene desde cero
    setSelectedBancoId(null);
    setSelectedFormaId(null);
    setAvailableFormas([]);
    // limpiar tasa/convertido/moneda resuelta para evitar confusión entre pagos
    setTasa(null);
    setConverted(null);
    setResolvedMoneda(null);
    setResolvedSource(null);
    setCandidatesTried(null);
    setErrors(null);
  }

  function deletePayment(index: number) {
    setPayments((p) => p.filter((_, i) => i !== index));
  }

  // calcular suma de equivalencias (monto / tasa.monto) si están presentes en cada pago
  // Helper: try to derive an equivalencia for a payment if not present
  function deriveEquivalencia(p: any) {
    try {
      if (p === null || p === undefined) return 0;
      if (Number.isFinite(Number(p.equivalencia))) return Number(p.equivalencia);
      // prefer per-payment tasa if provided
      const tval = p?.tasa_monto ?? p?.tasa?.monto ?? tasa?.monto ?? pedidoData?.tasa_cambio_monto ?? null;
      const tm = Number.isFinite(Number(tval)) ? Number(tval) : NaN;
      const m = Number.isFinite(Number(p.monto)) ? Number(p.monto) : NaN;
      if (Number.isFinite(m) && Number.isFinite(tm) && tm !== 0) return Number((m / tm).toFixed(2));
    } catch (e) {
      // fallthrough
    }
    return 0;
  }

  const paymentsEquivalenciaSum = payments.reduce((s, p) => s + deriveEquivalencia(p), 0);
  // mostrar also raw sum for reference
  const paymentsRawSum = payments.reduce((s, p) => s + (Number(p.monto || 0)), 0);

  // Calcular equivalencia del input actual para descontarlo del restante en tiempo real
  const currentInputEquiv = (() => {
    const m = Number(String(monto || '').replace(',', '.'));
    const t = tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa && tasa.monto ? Number(String(tasa.monto).replace(',', '.')) : NaN);
    if (Number.isFinite(m) && Number.isFinite(t) && t !== 0) {
      return m / t;
    }
    return 0;
  })();

  const remaining = pedidoTotal !== null ? Math.max(0, Number((pedidoTotal - paymentsEquivalenciaSum - currentInputEquiv).toFixed(2))) : null;
  // Para los botones de "Varios pagos": lo que falta según la lista (sin el monto que se está escribiendo)
  const montoEscrito = Number(String(monto || '').replace(',', '.'));
  const hayMontoEscrito = Number.isFinite(montoEscrito) && montoEscrito > 0;
  const restanteSinEscrito = pedidoTotal !== null ? Math.max(0, Number((pedidoTotal - paymentsEquivalenciaSum).toFixed(2))) : null;
  // monto bruto en la moneda de la tasa necesario para cubrir el restante (raw = remaining * tasa.monto)
  const amountToPayInCurrency = (tasa && typeof tasa.monto === 'number' && remaining !== null) ? Number((Number(tasa.monto) * Number(remaining)).toFixed(2)) : null;

  async function handleSubmit() {
    // Si ya hay pagos acumulados, no requerimos validar el formulario actual (no vamos a crear uno nuevo)
    if (payments.length === 0) {
      if (!validate()) return;
    } else {
      // limpiar errores previos
      setErrors(null);
    }
    // Si hay total del pedido conocido, validar concordancia usando derivación más robusta
    if (pedidoTotal !== null) {
      if (payments && payments.length > 0) {
        // validar usando equivalencias derivadas
        const tol = 0.05; // tolerancia aumentada ligeramente
        if (!Number.isFinite(paymentsEquivalenciaSum) || Math.abs(paymentsEquivalenciaSum - pedidoTotal) > tol) {
          setErrors(`La suma de los importes equivalentes (${paymentsEquivalenciaSum.toFixed(2)}) no coincide con el total del pedido (${(pedidoTotal).toFixed(2)})`);
          return;
        }
      } else {
        // single payment: validar usando equivalencia calculada con la tasa actual
        const single = Number(String(monto).replace(',', '.'));
        const t = tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa && tasa.monto ? Number(String(tasa.monto).replace(',', '.')) : NaN);
        const singleEquiv = Number.isFinite(single) && Number.isFinite(t) && t !== 0 ? single / t : NaN;
        if (!Number.isFinite(singleEquiv) || Math.abs(singleEquiv - pedidoTotal) > 0.05) {
          setErrors('El equivalente del pago (monto/tasa) debe coincidir con el total del pedido');
          return;
        }
      }
    }

    setLoading(true);
    setErrors(null);
    try {
      if (payments && payments.length > 0) {
        let createdCount = 0;
        const createdPayments: any[] = [];
        // Optimización: Crear pagos en paralelo
        const newPaymentsToCreate = payments.filter(p => !p?.existing && !p?.id);
        const results = await Promise.all(newPaymentsToCreate.map(async (p) => {
          // asegurar client_uid en el body para idempotencia server-side
          const body = { ...p, pedido_venta_id: pedidoId, client_uid: p.client_uid ?? makeClientUid() };
          // Asegurar que el body incluye la tasa y símbolo correctos para este pago
          try {
            if (body.tasa === undefined || body.tasa === null) {
              body.tasa = p.tasa ?? (tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa?.monto ? Number(String(tasa.monto).replace(',', '.')) : null));
            }
            if (!body.tasa_simbolo) {
              body.tasa_simbolo = p.tasa_simbolo ?? tasa?.simbolo ?? resolvedMoneda ?? null;
            }
            if (body.tasa !== undefined && body.tasa !== null && body.tasa_monto === undefined) body.tasa_monto = body.tasa;
          } catch (e) { /* ignore */ }

          // comprobar tasa para el banco del pago antes de crear
          if (body.banco_id) {
            const ok = await checkTasaForBanco(body.banco_id);
            if (!ok) return null;
          }

          try {
            const normalizeSymbol = (s: any) => s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
            let symbolFromFormaOrBanco: string | null = null;
            try {
              const formaForBody = availableFormas.find((f) => Number(f.id) === Number(body.forma_pago_id));
              symbolFromFormaOrBanco = extractMonedaFromDetalles(formaForBody?.detalles) || null;
            } catch (e) { }

            if (!symbolFromFormaOrBanco) {
              try {
                const bancoForBody = bancos.find((b) => b.id === body.banco_id) as any | undefined;
                symbolFromFormaOrBanco = bancoForBody?.moneda ?? bancoForBody?.currency ?? null;
              } catch (e) { }
            }

            if (symbolFromFormaOrBanco) {
              const symClean = normalizeSymbol(symbolFromFormaOrBanco);
              const tasaObjForSym = await getTasaBySimbolo(symClean as string);
              if (tasaObjForSym && Number.isFinite(Number(tasaObjForSym.monto))) {
                const n = Number(tasaObjForSym.monto);
                body.tasa = n;
                body.tasa_monto = n;
                body.tasa_simbolo = normalizeSymbol(tasaObjForSym.simbolo ?? symClean ?? null);
              } else if (tasa && (typeof tasa.monto === 'number' || (tasa?.monto && !Number.isNaN(Number(String(tasa.monto).replace(',', '.')))))) {
                const tasaVal = typeof tasa.monto === 'number' ? Number(tasa.monto) : Number(String(tasa.monto).replace(',', '.'));
                body.tasa = tasaVal;
                body.tasa_monto = tasaVal;
                body.tasa_simbolo = normalizeSymbol(tasa?.simbolo ?? resolvedMoneda ?? body.tasa_simbolo ?? null);
              }
            }

            // Añadir moneda explícita si falta
            const bancoForBody = bancos.find((b) => b.id === body.banco_id) as any | undefined;
            body.moneda = body.moneda ?? (bancoForBody?.moneda ? String(bancoForBody.moneda).toUpperCase().replace(/[^A-Z0-9]/g, '') : (body.tasa_simbolo ?? null));

            body.forma_pago_id = Number(body.forma_pago_id) || Number(p.forma_pago_id) || Number(selectedFormaId) || body.forma_pago_id;
            body.banco_id = body.banco_id ?? p.banco_id ?? selectedBancoId ?? body.banco_id;

            const key = JSON.stringify(body);
            if (inFlightCreates.current.has(key)) return null;
            inFlightCreates.current.add(key);

            try {
              const resp = await apiFetch(`/pedidos-venta/${pedidoId}/pagos`, { method: 'POST', body: JSON.stringify(body) });
              return resp;
            } catch (errInner) {
              try {
                const resp2 = await apiFetch('/pagos', { method: 'POST', body: JSON.stringify(body) });
                return resp2;
              } catch (err2) {
                try {
                  const resp3 = await apiFetch('/pagos', { method: 'POST', body: JSON.stringify({ pago: body }) });
                  return resp3;
                } catch (err3) {
                  throw err3;
                }
              }
            }
          } catch (err: any) {
            throw err;
          }
        }));

        const finalResults = results.filter(r => r !== null);
        createdCount = finalResults.length;
        createdPayments.push(...finalResults);
        // Cobrar primero: los pagos quedan guardados; producir y completar van en "2. Producción"
        exito({ solo_pago: true });
        toast.success('Pagos guardados: el pedido pasa a Producción');
        if (onClose) onClose();
        if (createdCount >= 0) return;
        // Intentar completar automáticamente órdenes de producción asociadas antes de bloquear
        try {
          await tryAutoCompleteOrdersForPedido(pedidoId);
        } catch (errAuto) {
          console.error('No se pudieron completar órdenes de producción automáticamente', errAuto);
          toast.error('No se pudieron completar las órdenes de producción asociadas. Revise el servidor.');
          setLoading(false);
          return;
        }
        // Optimización: Confiar en el proceso previo y evitar consulta extra de pedidoHasPendingProduction
        const data = await completarPedidoVenta(pedidoId);

        // Verificar que el pedido ahora incluye los pagos recién creados
        try {
          const fresh = await getPedidoVenta(pedidoId);
          const pagosList = await pagosRegistrados(pedidoId);

          if (createdCount > 0 && pagosList.length === 0) {
            setErrors('Pedido completado pero no se detectaron pagos asociados. Revisa la respuesta del servidor.');
            toast.error('Pedido completado pero no se detectaron pagos asociados');
            exito(fresh || data);
            if (onClose) onClose();
            setLoading(false);
            return;
          }
        } catch (e) {
          console.warn('No se pudo verificar pagos tras completar', e);
        }
        exito(data);
        toast.success('Pagos registrados y pedido completado correctamente');
        if (onClose) onClose();
      } else {
        const payload: any = {
          pago: {
            forma_pago_id: selectedFormaId,
            monto: Number(String(monto).replace(',', '.')),
          },
        };
        if (selectedBancoId) payload.pago.banco_id = selectedBancoId;
        if (referencia) payload.pago.referencia = referencia;
        if (fecha) {
          try {
            const now = new Date();
            const hh = String(now.getHours()).padStart(2, '0');
            const mm = String(now.getMinutes()).padStart(2, '0');
            const ss = String(now.getSeconds()).padStart(2, '0');
            const iso = new Date(`${fecha}T${hh}:${mm}:${ss}`);
            payload.pago.fecha_transaccion = iso.toISOString();
          } catch (err) {
            payload.pago.fecha_transaccion = new Date().toISOString();
          }
        } else {
          payload.pago.fecha_transaccion = new Date().toISOString();
        }

        // asegurarnos de incluir client_uid y tasa en el pago enviado
        try {
          payload.pago.client_uid = payload.pago.client_uid ?? makeClientUid();
          // Prefer symbol declared in the forma de pago details, then banco, then UI `tasa`.
          try {
            const normalizeSymbol = (s: any) => s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
            let symbolFromFormaOrBanco: string | null = null;
            try {
              const formaSel = availableFormas.find((f) => Number(f.id) === Number(selectedFormaId));
              symbolFromFormaOrBanco = extractMonedaFromDetalles(formaSel?.detalles) || null;
            } catch (e) { }
            if (!symbolFromFormaOrBanco && selectedBancoId) {
              try {
                const bancoForPayload = bancos.find((b) => b.id === selectedBancoId) as any | undefined;
                symbolFromFormaOrBanco = bancoForPayload?.moneda ?? bancoForPayload?.currency ?? null;
              } catch (e) { }
            }
            if (symbolFromFormaOrBanco) {
              const symClean = normalizeSymbol(symbolFromFormaOrBanco);
              const tasaObjForSym = await getTasaBySimbolo(symClean as string);
              if (tasaObjForSym && Number.isFinite(Number(tasaObjForSym.monto))) {
                const n = Number(tasaObjForSym.monto);
                payload.pago.tasa = n;
                payload.pago.tasa_monto = n;
                payload.pago.tasa_simbolo = normalizeSymbol(tasaObjForSym.simbolo ?? symClean ?? null);
              } else {
                // fallback to UI tasa
                if (tasa && (typeof tasa.monto === 'number' || (tasa?.monto && !Number.isNaN(Number(String(tasa.monto).replace(',', '.')))))) {
                  const tasaVal = typeof tasa.monto === 'number' ? Number(tasa.monto) : Number(String(tasa.monto).replace(',', '.'));
                  payload.pago.tasa = tasaVal;
                  payload.pago.tasa_monto = tasaVal;
                  payload.pago.tasa_simbolo = normalizeSymbol(tasa?.simbolo ?? resolvedMoneda ?? payload.pago.tasa_simbolo ?? null);
                }
              }
            } else {
              if (tasa && (typeof tasa.monto === 'number' || (tasa?.monto && !Number.isNaN(Number(String(tasa.monto).replace(',', '.')))))) {
                const tasaVal = typeof tasa.monto === 'number' ? Number(tasa.monto) : Number(String(tasa.monto).replace(',', '.'));
                payload.pago.tasa = tasaVal;
                payload.pago.tasa_monto = tasaVal;
                payload.pago.tasa_simbolo = normalizeSymbol(tasa?.simbolo ?? resolvedMoneda ?? payload.pago.tasa_simbolo ?? null);
              }
            }
          } catch (e) {
            // noop
          }
          // añadir moneda explícita basada en banco si no está presente
          try {
            const bancoForPayload = bancos.find((b) => b.id === payload.pago.banco_id) as any | undefined;
            payload.pago.moneda = payload.pago.moneda ?? (bancoForPayload?.moneda ? String(bancoForPayload.moneda).toUpperCase().replace(/[^A-Z0-9]/g, '') : payload.pago.tasa_simbolo ?? null);
          } catch (e) { /* ignore */ }
        } catch (e) { /* ignore */ }
        // Asegurar que usamos la forma/banco seleccionados para el pago único
        try {
          payload.pago.forma_pago_id = Number(payload.pago.forma_pago_id) || Number(selectedFormaId) || payload.pago.forma_pago_id;
          payload.pago.banco_id = payload.pago.banco_id ?? selectedBancoId ?? payload.pago.banco_id;
        } catch (e) { /* ignore */ }
        // debug final del pago que se enviará en el completar
        // eslint-disable-next-line no-console
        console.debug('create-pago-final-single', payload.pago);

        // Cobrar primero: solo se guarda el pago
        {
          await guardarPagoPedido(pedidoId, payload.pago);
          exito({ solo_pago: true });
          toast.success('Pago guardado: el pedido pasa a Producción');
          if (onClose) onClose();
          return;
        }
        // eslint-disable-next-line no-unreachable
        try { await createMissingOrdersForPedido(pedidoId); } catch (e) { console.debug(e); }
        if (await pedidoHasPendingProduction(pedidoId)) {
          toast.error(avisoPendientes(), { duration: 10000 }); setErrors(avisoPendientes());
          setLoading(false);
          return;
        }
        const data = await completarPedidoVenta(pedidoId, payload.pago);
        // Verificar que el pago quedó asociado
        try {
          const fresh = await getPedidoVenta(pedidoId);
          const pagosList = await pagosRegistrados(pedidoId);
          if (!pagosList || pagosList.length === 0) {
            exito(fresh);
            if (onClose) onClose();
            setLoading(false);
            return;
          }
        } catch (e) {
          console.warn('No se pudo verificar pago tras completar', e);
        }
        exito(data);
        toast.success('Pago registrado y pedido completado correctamente');
        if (onClose) onClose();
      }
    } catch (e: any) {
      console.error('Error registrando pago', e);
      if (e?.status === 409) setErrors('Error de inventario: conflicto al consumir stock reservado');
      else if (e?.message) setErrors(textoError(e));
      else setErrors('Error registrando pago');
      try { toast.error(textoError(e), { duration: 12000 }); } catch (err) { /* noop */ }
    } finally {
      setLoading(false);
    }

    // continue
  }

  // Acción rápida: crear 1 pago y completar pedido en un solo click
  async function handleAddAndComplete() {
    // Si ya hay pagos parciales en memoria, delegar a handleSubmit()
    // handleSubmit se encarga de crear los pagos en el servidor y luego completar el pedido.
    try {
      if (payments && payments.length > 0) {
        await handleSubmit();
        return;
      }
    } catch (err) {
      console.error('Error al crear pagos previos antes de completar', err);
      setErrors('Error creando pagos previos');
      return;
    }

    // NOTA: Se eliminó el "fast path" que completaba sin enviar pago cuando remaining <= 0.009
    // Siempre debemos crear el pago cuando el usuario está en este formulario.
    // El flujo correcto pasa por la validación y envío del pago más abajo.

    if (!validate()) return;
    // Validar que la suma del pago actual + pagos existentes cubra el total del pedido
    try {
      if (pedidoTotal !== null) {
        const pagoMonto = Number(String(monto).replace(',', '.'));
        const tval = tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa && tasa.monto ? Number(String(tasa.monto).replace(',', '.')) : NaN);
        const pagoEquiv = (Number.isFinite(pagoMonto) && Number.isFinite(tval) && tval !== 0) ? Number((pagoMonto / tval).toFixed(2)) : NaN;
        const existingSum = payments.reduce((s, p) => s + deriveEquivalencia(p), 0);
        const totalAfter = existingSum + (Number.isFinite(pagoEquiv) ? pagoEquiv : 0);
        // Si no pudimos calcular equivalencia del pago, bloquear para evitar completar incorrectamente
        if (!Number.isFinite(pagoEquiv)) {
          setErrors('No se pudo calcular el equivalente del pago con la tasa actual. Ajusta la tasa o el monto.');
          return;
        }
        if (Math.abs(totalAfter - pedidoTotal) > 0.05) {
          setErrors('La suma de los importes equivalentes no coincide con el total del pedido. Ajusta el monto o añade más pagos.');
          return;
        }
      }
    } catch (err) {
      // continuar con validación principal si ocurre algo inesperado
    }
    setLoading(true);
    setErrors(null);
    try {
      const pago: any = {
        forma_pago_id: selectedFormaId,
        monto: Number(String(monto).replace(',', '.')),
      };
      if (selectedBancoId) pago.banco_id = selectedBancoId;
      if (referencia) pago.referencia = referencia;
      if (fecha) {
        try {
          const now = new Date();
          const hh = String(now.getHours()).padStart(2, '0');
          const mm = String(now.getMinutes()).padStart(2, '0');
          const ss = String(now.getSeconds()).padStart(2, '0');
          const iso = new Date(`${fecha}T${hh}:${mm}:${ss}`);
          pago.fecha_transaccion = iso.toISOString();
        } catch (err) {
          pago.fecha_transaccion = new Date().toISOString();
        }
      } else {
        pago.fecha_transaccion = new Date().toISOString();
      }

      try {
        // comprobar tasa del banco antes de enviar
        if (pago.banco_id) {
          const ok = await checkTasaForBanco(pago.banco_id);
          if (!ok) { setLoading(false); return; }
        }
        // Asegurar que el pago que vamos a enviar contiene client_uid y la tasa correcta
        try {
          pago.client_uid = pago.client_uid ?? makeClientUid();
          // Prefer symbol declared in the forma de pago details, then banco, then UI `tasa`.
          try {
            const normalizeSymbol = (s: any) => s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
            let symbolFromFormaOrBanco: string | null = null;
            try {
              const formaSel = availableFormas.find((f) => Number(f.id) === Number(pago.forma_pago_id));
              symbolFromFormaOrBanco = extractMonedaFromDetalles(formaSel?.detalles) || null;
            } catch (e) { }
            if (!symbolFromFormaOrBanco && pago.banco_id) {
              try {
                const bancoForP = bancos.find((b) => b.id === pago.banco_id) as any | undefined;
                symbolFromFormaOrBanco = bancoForP?.moneda ?? bancoForP?.currency ?? null;
              } catch (e) { }
            }
            if (symbolFromFormaOrBanco) {
              const symClean = normalizeSymbol(symbolFromFormaOrBanco);
              const tasaObjForSym = await getTasaBySimbolo(symClean as string);
              if (tasaObjForSym && Number.isFinite(Number(tasaObjForSym.monto))) {
                const n = Number(tasaObjForSym.monto);
                pago.tasa = n;
                pago.tasa_monto = n;
                pago.tasa_simbolo = normalizeSymbol(tasaObjForSym.simbolo ?? symClean ?? null);
              } else {
                if (tasa && (typeof tasa.monto === 'number' || (tasa?.monto && !Number.isNaN(Number(String(tasa.monto).replace(',', '.')))))) {
                  const tasaVal = typeof tasa.monto === 'number' ? Number(tasa.monto) : Number(String(tasa.monto).replace(',', '.'));
                  pago.tasa = pago.tasa ?? tasaVal;
                  pago.tasa_monto = pago.tasa ?? tasaVal;
                  pago.tasa_simbolo = normalizeSymbol(pago.tasa_simbolo ?? tasa?.simbolo ?? resolvedMoneda ?? null);
                }
              }
            } else {
              if (tasa && (typeof tasa.monto === 'number' || (tasa?.monto && !Number.isNaN(Number(String(tasa.monto).replace(',', '.')))))) {
                const tasaVal = typeof tasa.monto === 'number' ? Number(tasa.monto) : Number(String(tasa.monto).replace(',', '.'));
                pago.tasa = pago.tasa ?? tasaVal;
                pago.tasa_monto = pago.tasa ?? tasaVal;
                pago.tasa_simbolo = normalizeSymbol(pago.tasa_simbolo ?? tasa?.simbolo ?? resolvedMoneda ?? null);
              }
            }
          } catch (e) { /* ignore */ }
        } catch (e) { /* ignore */ }
        // Forzar uso de la forma/banco seleccionados antes de enviar en add-and-complete
        try {
          pago.forma_pago_id = Number(pago.forma_pago_id) || Number(selectedFormaId) || pago.forma_pago_id;
          pago.banco_id = pago.banco_id ?? selectedBancoId ?? pago.banco_id;
        } catch (e) { /* ignore */ }
        // debug final del pago que se enviará en add-and-complete
        // eslint-disable-next-line no-console
        console.debug('create-pago-final-add-and-complete', pago);
        console.log('🔍 PAGO ENVIADO AL BACKEND:', JSON.stringify(pago, null, 2));
        console.log('🔍 pedidoId:', pedidoId);

        // Validar que el pago tiene los campos requeridos antes de enviar
        if (!pago.forma_pago_id || !pago.banco_id || !pago.monto) {
          const faltantes = [];
          if (!pago.forma_pago_id) faltantes.push('forma_pago_id');
          if (!pago.banco_id) faltantes.push('banco_id');
          if (!pago.monto) faltantes.push('monto');
          const msg = `Faltan campos requeridos para el pago: ${faltantes.join(', ')}`;
          console.error('❌ VALIDACIÓN FRONTEND:', msg);
          setErrors(msg);
          toast.error(msg);
          setLoading(false);
          return;
        }

        // Cobrar primero: solo se guarda el pago; producir y completar van en la parte "2. Producción"
        {
          await guardarPagoPedido(pedidoId, { ...pago, moneda: pago.moneda || pago.tasa_simbolo || resolvedMoneda });
          exito({ solo_pago: true });
          toast.success('Pago guardado: el pedido pasa a Producción');
          if (onClose) onClose();
          return;
        }
        // (Antes: se pagaba y completaba en un solo envío con el endpoint atómico)
        // eslint-disable-next-line no-unreachable
        try {
          // Obtener almacén de venta para el endpoint atómico
          let almacenVentaId: number | null = null;
          try {
            const ares: any = await getAlmacenes();
            const list = Array.isArray(ares) ? ares : (ares?.data || []);
            const ventaAlm = (list || []).find((a: any) => {
              if (!a) return false;
              if (a.es_materia_prima === true) return false;
              const tipo = String(a.tipo || '').toLowerCase();
              if (!tipo) return true;
              return !tipo.includes('materia') && !tipo.includes('materiaprima');
            });
            if (ventaAlm && ventaAlm.id) almacenVentaId = Number(ventaAlm.id);
          } catch (eAlm) {
            console.warn('No se pudo obtener almacén de venta', eAlm);
          }

          if (!almacenVentaId) {
            throw new Error('No se pudo determinar el almacén de venta');
          }

          // Calcular equivalencia para el pago
          let equivalencia: number | null = null;
          try {
            const m = Number(String(pago.monto || '').replace(',', '.'));
            const t = pago.tasa ?? (tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : null);
            if (Number.isFinite(m) && Number.isFinite(t) && t !== 0) {
              equivalencia = Number((m / t).toFixed(2));
            }
          } catch (e) { /* ignore */ }

          const pagoParaEnviar = {
            ...pago,
            equivalencia,
            moneda: pago.moneda || pago.tasa_simbolo || resolvedMoneda
          };

          console.log('🚀 Intentando completar pedido con endpoint atómico...');
          let data: any;
          try {
            // INTENTO 1: Usar endpoint atómico optimizado (500ms-2s)
            data = await completarPedidoAtomico(pedidoId, almacenVentaId, pagoParaEnviar);
            console.log('✅ RESPUESTA DEL BACKEND (atómico):', JSON.stringify(data, null, 2));
          } catch (errAtomico: any) {
            // FALLBACK: Si el endpoint no existe (404) o falla, usar proceso legacy
            if (errAtomico?.status === 404 || errAtomico?.message?.includes('404')) {
              console.warn('⚠️ Endpoint atómico no disponible, usando proceso legacy...');
              toast.info('Usando proceso estándar de completado...');

              // Proceso legacy: completar órdenes + crear pago + completar pedido
              try {
                await tryAutoCompleteOrdersForPedido(pedidoId);
              } catch (errAuto) {
                console.error('No se pudieron completar órdenes de producción automáticamente', errAuto);
                toast.error('No se pudieron completar las órdenes de producción asociadas. Revise el servidor.');
                setLoading(false);
                return;
              }

              try {
                await createMissingOrdersForPedido(pedidoId);
              } catch (e) {
                console.debug(e);
              }

              data = await completarPedidoVenta(pedidoId, pago);
              console.log('✅ RESPUESTA DEL BACKEND (legacy):', JSON.stringify(data, null, 2));
            } else {
              // Si NO es un 404, es un error real del servidor
              throw errAtomico;
            }
          }

          // Verificar asociación del pago, solo si el servidor no lo confirmó ya en su respuesta
          if (!data?.pago && !data?.result?.pago) try {
            const fresh = await getPedidoVenta(pedidoId);
            console.log('🔍 PEDIDO FRESH (después de completar):', JSON.stringify(fresh, null, 2));
            // Buscar pagos en múltiples posibles campos
            const pagosList = await pagosRegistrados(pedidoId);

            console.log('🔍 PAGOS ENCONTRADOS:', pagosList?.length || 0, pagosList);

            // Si el backend reportó éxito y devolvió un pago, lo consideramos válido aun si el "fresh" falla
            if (pagosList.length === 0 && !data?.pago) {
              exito(fresh || data);
              if (onClose) onClose();
              setLoading(false);
              return;
            }
          } catch (e) {
            console.warn('No se pudo verificar pago tras completar (addAndComplete)', e);
          }
          exito(data);
          setShowSuccess(true);
          setTimeout(() => setShowSuccess(false), 1600);
          toast.success('Pago registrado y pedido completado');
          if (onClose) onClose();
          return;
        } catch (e: any) {
          throw e;
        }
      } catch (e: any) {
        console.error('Error en AddAndComplete', e);
        setErrors(textoError(e));
        try { toast.error(textoError(e), { duration: 12000 }); } catch (err) { }
      } finally {
        setLoading(false);
      }
    } catch (e: any) {
      console.error('Error en AddAndComplete', e);
      setErrors(textoError(e));
      try { toast.error(textoError(e), { duration: 12000 }); } catch (err) { }
      setLoading(false);
    }
  }

  const selectedBanco = bancos.find((b) => b.id === selectedBancoId) as Banco | undefined;
  const selectedForma = availableFormas.find((f) => f.id === selectedFormaId) as Forma | undefined;

  function getFormaNameById(id?: number) {
    const f = globalFormas.find((g) => Number(g.id) === Number(id)) || availableFormas.find((g) => Number(g.id) === Number(id));
    return f?.nombre ?? `Forma ${id ?? ''}`;
  }

  function getBancoNameById(id?: number) {
    const b = bancos.find((x) => x.id === id);
    return b?.nombre ?? `Banco ${id ?? ''}`;
  }

  // Agrupar totales por moneda (symbol) — sumar si varios bancos comparten la misma moneda
  const currencyTotals: Record<string, { symbol: string; amount: number; banks: number[]; bankNames: string[] }> = {};
  try {
    Object.entries(bankTotalsMap).forEach(([bankId, amt]) => {
      const idNum = Number(bankId);
      const tasaForBank = bankTasasMap[idNum];
      const symbol = (tasaForBank?.simbolo ?? tasaForBank?.symbol ?? String(((bancos.find(b => b.id === idNum) as any)?.moneda ?? '') || '')) || String(tasaForBank?.simbolo ?? tasaForBank?.symbol ?? '');
      const key = String(symbol || `BANK_${bankId}`);
      if (!currencyTotals[key]) {
        currencyTotals[key] = { symbol: key, amount: 0, banks: [], bankNames: [] };
      }
      currencyTotals[key].amount += Number(amt || 0);
      currencyTotals[key].banks.push(idNum);
      currencyTotals[key].bankNames.push(getBancoNameById(idNum));
    });
  } catch (err) {
    // ignore
  }

  // Si el total base ya está representado en USD (o variante), ocultaremos USD en las conversiones
  const hideUsdIfBase: boolean = (() => {
    try {
      const pedidoVal = Number(pedidoTotal ?? 0);
      if (!pedidoVal || pedidoVal === 0) return false;
      const tol = 0.01;
      for (const [sym, v] of Object.entries(currencyTotals)) {
        const s = String(sym || '').toUpperCase();
        // considerar variantes USD (USDT, US$, DOLAR) — normalizar para detectar familia USD
        const sNorm = String(s).replace(/[^A-Z0-9]/g, '');
        if (!/USD|USDT|USDC|DOLAR|US\$/.test(sNorm) && !sNorm.includes('USD')) continue;
        if (Math.abs(Number(v.amount || 0) - pedidoVal) <= tol) return true;
      }
    } catch (e) { }
    return false;
  })();

  // Debug: (moved later, después de conocer baseSymbol y symbolTasaMap)

  function isUsdFamily(sym?: string) {
    if (!sym) return false;
    const s = String(sym || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /USD|USDT|USDC|DOLAR|US\$/.test(s) || s.includes('USD');
  }

  function isBsFamily(sym?: string) {
    if (!sym) return false;
    const s = String(sym || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /BS|VES|BOL|BOLIVAR/.test(s) || s.includes('BS') || s.includes('VES');
  }

  // Construir mapa símbolo -> tasa.monto (usar bankTasasMap)
  const symbolTasaMap: Record<string, number> = {};
  try {
    Object.values(bankTasasMap).forEach((t: any) => {
      const sym = String(t?.simbolo ?? t?.symbol ?? '').trim() || '';
      if (!sym) return;
      if (!symbolTasaMap[sym]) symbolTasaMap[sym] = Number(t.monto || t?.amount || 0);
    });
  } catch (err) {
    // ignore
  }

  // Detectar símbolo base del pedido (intentar pedidoData.moneda, sino resolvedMoneda/tasa)
  const baseSymbol = (String((pedidoData?.moneda ?? resolvedMoneda ?? tasa?.simbolo ?? '') || '').trim() || '').toUpperCase();

  // Debug: valores clave para diagnosticar duplicados de USD y conversiones
  try {
    // eslint-disable-next-line no-console
    console.debug('payment-debug', { pedidoTotal, baseSymbol, currencyTotals, symbolTasaMap, hideUsdIfBase });
  } catch (e) { }

  function renderConversions(baseValue: number | null) {
    if (baseValue === null) return null;
    const items: any[] = [];
    try {
      Object.entries(symbolTasaMap).forEach(([sym, tm]) => {
        if (!tm || !Number.isFinite(tm)) return;
        const symUp = String(sym || '').toUpperCase();
        // Ocultar conversiones a USD-family por política de UX (no mostrar USD redundante)
        if (isUsdFamily(symUp)) return;
        const normalize = (s: string) => String(s || '').replace(/[^A-Z0-9]/g, '').toUpperCase();
        const baseNorm = normalize(baseSymbol || '');
        const symNorm = normalize(symUp || '');
        // Si la moneda base coincide con la conversión (o son variantes de USD), ocultar para evitar redundancia
        if (baseNorm && (baseNorm === symNorm)) return;
        // Si la moneda base coincide con BS-family, anotarlo (se mostrará normalmente)
        // Nota: USD ya fue filtrado arriba; adicionalmente, si detectamos que el total está representado en USD por bancos
        // no mostramos USD (ya cubierto). Mantener BS visible.
        if (hideUsdIfBase && symNorm.includes('USD')) return;
        const conv = Number((baseValue * Number(tm)).toFixed(2));
        items.push({ sym: symUp, conv });
      });
      // ordenar: preferir BS primero, luego USD, luego alfabético
      items.sort((a, b) => {
        const order = (s: string) => {
          if (s === 'BS' || s === 'VES') return 0;
          if (s === 'USD') return 1;
          return 2;
        };
        const oa = order(a.sym);
        const ob = order(b.sym);
        if (oa !== ob) return oa - ob;
        return a.sym.localeCompare(b.sym);
      });
    } catch (err) {
      // ignore
    }
    if (items.length === 0) return null;
    return (
      <div className="mt-2 text-xs text-gray-600">
        {items.map((it) => (
          <div key={it.sym} className="mb-2 transition-opacity duration-300 hover:scale-105 transform">
            <div className="text-xs text-gray-500">{it.sym}:</div>
            <div className="font-medium text-sm">{it.conv.toFixed(2)}</div>
          </div>
        ))}
      </div>
    );
  }

  // Estilo nuevo (maqueta aprobada maquetas/estilo-nuevo/panel-pago.html): arriba "← Volver al pedido", título y
  // Pago único / Varios pagos; a la izquierda el formulario (tasa y equivalencia en una línea, y la lista de pagos
  // en "Varios pagos"); a la derecha el resumen (total en $ y Bs una vez, Pagado, Falta pagar) con el botón.
  // En teléfono el botón queda fijo abajo con lo que falta pagar. Mismos cálculos y la misma forma de guardar.
  const tasaBs = (() => {
    const bsEntry = Object.entries(symbolTasaMap).find(([s]) => isBsFamily(s));
    if (bsEntry) return { sym: bsEntry[0], rate: bsEntry[1] };
    if (tasa && isBsFamily(tasa.simbolo) && Number.isFinite(Number(tasa.monto))) return { sym: tasa.simbolo, rate: Number(tasa.monto) };
    return null;
  })();
  const enBs = (v: number | null) => (v !== null && tasaBs && tasaBs.rate > 0 ? `${tasaBs.sym} ${(v * tasaBs.rate).toFixed(2)}` : null);
  const equivalencia = (() => {
    const m = Number(String(monto || '').replace(',', '.'));
    const t = tasa && typeof tasa.monto === 'number' ? Number(tasa.monto) : (tasa && tasa.monto ? Number(String(tasa.monto).replace(',', '.')) : NaN);
    if (!Number.isFinite(m) || !Number.isFinite(t) || t === 0) return null;
    return m / t;
  })();
  const campo = 'mt-1 h-11 w-full rounded-[11px] border border-input bg-background px-3 text-sm outline-none focus:border-foreground disabled:opacity-60';
  const etiqueta = 'block text-[12.5px] font-semibold text-foreground';
  const faltaRojo = remaining !== null && remaining > 0.009;

  // La cuenta "Cashea" (lo que financia Cashea) no se elige a mano: solo desde la opción Cashea
  const bancosVisibles = bancos.filter((b) => String(b.nombre || '').trim().toLowerCase() !== 'cashea');
  const pagadoAntes = payments.filter((p) => p.existing).reduce((s, p) => s + deriveEquivalencia(p), 0);
  // Almacén donde entra el perfume preparado (el primero que no es de materia prima)
  const almacenDeVenta = async (): Promise<number | null> => {
    const ares: any = await getAlmacenes();
    const list = Array.isArray(ares) ? ares : (ares?.data || []);
    const venta = (list || []).find((a: any) => a && a.es_materia_prima !== true && !String(a.tipo || '').toLowerCase().includes('materia'));
    return venta?.id ? Number(venta.id) : null;
  };

  const pagarConCashea = async (datos: DatosCashea) => {
    if (loading) return;
    setLoading(true);
    setErrors(null);
    try {
      // Cobrar primero: se guardan los pagos de Cashea; producir y completar van en "2. Producción"
      await guardarPagoCasheaPedido(pedidoId, datos);
      exito({ solo_pago: true });
      toast.success('Pago con Cashea guardado: el pedido pasa a Producción');
      if (onClose) onClose();
    } catch (e: any) {
      console.error('Error registrando pago con Cashea', e);
      const texto = textoError(e);
      setErrors(texto);
      try { toast.error(texto, { duration: 12000 }); } catch { /* noop */ }
    } finally {
      setLoading(false);
    }
  };

  const botones = (
    <>
      {/* Varios pagos: "Añadir" sigue visible mientras haya un monto escrito (aunque complete el total);
          "Completar" aparece cuando la lista ya cubre el total y no queda nada escrito sin añadir */}
      {paymentMode === 'multiple' && (hayMontoEscrito || restanteSinEscrito === null || restanteSinEscrito > 0.009) && (
        <Button onClick={handleAddPayment} disabled={loading} variant="outline" className="h-11 w-full rounded-xl">
          Añadir pago parcial
        </Button>
      )}
      {paymentMode === 'multiple' && pedidoTotal !== null && restanteSinEscrito !== null && restanteSinEscrito <= 0.009 && !hayMontoEscrito ? (
        <Button onClick={handleAddAndComplete} disabled={loading} className="h-12 w-full rounded-xl bg-foreground text-[15px] text-white hover:bg-black">
          {loading ? 'Procesando...' : 'Guardar pagos'}
        </Button>
      ) : paymentMode === 'single' ? (
        <Button onClick={handleAddAndComplete} disabled={loading} className="h-12 w-full rounded-xl bg-foreground text-[15px] text-white hover:bg-black">
          {loading ? 'Procesando...' : 'Guardar pago'}
        </Button>
      ) : null}
    </>
  );

  return (
    <div className={embedded
      ? "relative w-full flex flex-col"
      : `relative bg-card rounded-2xl shadow-lg w-full max-w-4xl z-10 mx-auto max-h-[85vh] flex flex-col overflow-hidden transform transition-all duration-300 ${mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'}`
    }>
      {/* Barra: volver, título y modo */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
        <button type="button" onClick={() => { if (onClose) onClose(); }} className="whitespace-nowrap text-[13px] font-semibold text-foreground underline decoration-[#a8874a] underline-offset-[3px]">
          ← Volver al pedido
        </button>
        <h3 className="order-3 w-full font-bell-mt text-[21px] font-normal sm:order-none sm:w-auto">Registrar pago</h3>
        <div className="ml-auto inline-flex rounded-full border border-border bg-muted p-[3px]" role="tablist" aria-label="Modo de pago">
          {([['single', 'Pago único'], ['multiple', 'Varios pagos'], ['cashea', 'Cashea']] as const).map(([m, t]) => (
            <button key={m} type="button" role="tab" aria-selected={paymentMode === m} onClick={() => { setPaymentMode(m); setErrors(null); }}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition sm:px-3.5 ${paymentMode === m ? (m === 'cashea' ? 'bg-[#5b3fa0] text-white' : 'bg-foreground text-white') : 'text-muted-foreground hover:text-foreground'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className={`${embedded ? 'p-4 sm:p-5' : 'p-4 sm:p-6'} overflow-y-auto flex-1 min-h-0`}>
        {paymentMode === 'cashea' ? (
          <CasheaPago pedidoId={pedidoId} pedido={pedidoData} bancos={bancosVisibles as any} formasGlobales={globalFormas}
            pagadoAntes={pagadoAntes} recargos={pedidoAjustes.filter((a) => String(a.tipo || '').toLowerCase() === 'recargo')}
            loading={loading} error={errors} onGuardar={pagarConCashea}
            onPedidoActualizado={(p) => {
              setPedidoData(p);
              const t = Number(p?.total_final ?? p?.total ?? 0);
              if (Number.isFinite(t)) setPedidoTotal(roundMoney(t));
              if (onPedidoActualizado) onPedidoActualizado(p);
            }} />
        ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-5">
          {/* Izquierda: formulario */}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            {borradorRecuperado && (
              <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
                <span>Recuperamos lo que habías escrito para este pedido.</span>
                <button type="button" onClick={descartarBorrador} className="min-h-9 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-muted">Borrar y empezar de nuevo</button>
              </div>
            )}
            {errors && <div className="mb-3 text-sm text-red-700">{errors}</div>}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={etiqueta}>Banco</label>
                <select className={campo} value={selectedBancoId ?? ''} onChange={(e) => setSelectedBancoId(e.target.value ? Number(e.target.value) : null)} disabled={loading}>
                  <option value="">-- Selecciona banco --</option>
                  {bancosVisibles.map((b) => (<option key={b.id} value={b.id}>{b.nombre}</option>))}
                </select>
                {selectedBanco && selectedBanco.formas_pago && selectedBanco.formas_pago.length > 0 && (
                  <div className="mt-1 text-xs text-muted-foreground">Formas de este banco: {selectedBanco.formas_pago.map(f => f.nombre).join(', ')}</div>
                )}
              </div>
              <div>
                <label className={etiqueta}>Forma de pago</label>
                <select className={campo} value={selectedFormaId ?? ''} onChange={(e) => setSelectedFormaId(e.target.value ? Number(e.target.value) : null)} disabled={loading}>
                  <option value="">-- Selecciona forma --</option>
                  {availableFormas.map((f) => (<option key={f.id} value={f.id}>{f.nombre}</option>))}
                </select>
                {selectedForma && selectedForma.detalles && (
                  <div className="mt-2 rounded-lg bg-muted p-2 text-xs text-foreground">
                    {selectedForma.detalles.numero_cuenta && <div><strong>Cuenta:</strong> {selectedForma.detalles.numero_cuenta}</div>}
                    {selectedForma.detalles.numero_telefono && <div><strong>Teléfono:</strong> {selectedForma.detalles.numero_telefono}</div>}
                    {selectedForma.detalles.documento && <div><strong>Documento:</strong> {selectedForma.detalles.documento}</div>}
                    {selectedForma.detalles.instrucciones && <div className="mt-1 text-muted-foreground">{selectedForma.detalles.instrucciones}</div>}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
              <div>
                <label className={etiqueta}>Monto{tasa?.simbolo ? ` (${tasa.simbolo})` : ''}</label>
                <input type="number" step="0.01" className={campo} value={monto} onChange={(e) => setMonto(e.target.value)} disabled={loading} placeholder="0.00" />
              </div>
              <div>
                <label className={etiqueta}>Referencia {(() => {
                  const f = availableFormas.find((f) => f.id === selectedFormaId);
                  const nombre = (f?.nombre || '').toLowerCase();
                  const isEf = nombre.includes('efect') || nombre.includes('efectivo');
                  return isEf ? <span className="font-normal text-muted-foreground">(opcional para efectivo)</span> : <span className="font-medium text-red-700">(requerida)</span>;
                })()}</label>
                <input type="text" className={campo} value={referencia} onChange={(e) => setReferencia(e.target.value)} disabled={loading} placeholder="Nº de la operación" />
              </div>
              <div>
                <label className={etiqueta}>Fecha</label>
                <input type="date" className={campo} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={loading} />
              </div>
            </div>

            {/* Tasa y equivalencia en una línea */}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-dashed border-border pt-3 text-[13px] text-muted-foreground">
              <span>Tasa <b className="text-foreground">{tasa?.simbolo ?? resolvedMoneda ?? '—'} {tasa?.monto ?? '—'}</b></span>
              <span>→ equivale a <b className="text-foreground">{equivalencia !== null ? `$${equivalencia.toFixed(2)}` : '—'}</b></span>
              <span className="text-xs">Se usa para revisar que cubra el total.</span>
            </div>

            {/* Varios pagos: lista de pagos agregados */}
            {(paymentMode === 'multiple' || payments.length > 0) && (
              <div className="mt-4 border-t border-border pt-3">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Pagos agregados ({payments.length})</p>
                {payments.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay pagos. Llena el formulario y toca “Añadir pago parcial”.</p>}
                <ul className="divide-y divide-border">
                  {(showAllPayments ? payments : payments.slice(0, 4)).map((p, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <div className="font-semibold">
                          {p.forma_nombre ? `${p.forma_nombre}` : 'Pago'}{p.banco_nombre ? ` · ${p.banco_nombre}` : ''}
                          {p.existing && <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[11px] font-normal text-muted-foreground">existente</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{p.referencia ? `Ref. ${p.referencia}` : ''}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold tabular-nums">{p.equivalencia !== null && p.equivalencia !== undefined ? `$${p.equivalencia.toFixed(2)}` : '—'}</div>
                        <div className="text-xs text-muted-foreground tabular-nums">{p.monto.toFixed ? p.monto.toFixed(2) : Number(p.monto).toFixed(2)} · <button className="text-red-700 underline-offset-2 hover:underline" onClick={() => deletePayment(i)}>Quitar</button></div>
                      </div>
                    </li>
                  ))}
                </ul>
                {payments.length > 4 && (
                  <button className="mt-1 text-sm text-foreground underline decoration-[#a8874a] underline-offset-[3px]" onClick={() => setShowAllPayments(s => !s)}>{showAllPayments ? 'Ver menos' : `Ver todos (${payments.length})`}</button>
                )}
              </div>
            )}
          </div>

          {/* Derecha: resumen */}
          {pedidoTotal !== null && (
            <aside className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total del pedido</p>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-bell-mt text-[38px] leading-none">${pedidoTotal.toFixed(2)}</span>
                {enBs(pedidoTotal) && <span className="text-[15px] text-muted-foreground">{enBs(pedidoTotal)}</span>}
              </div>
              {pedidoResumen && (pedidoResumen.descuentos > 0 || pedidoResumen.recargos > 0) && (
                <div className="space-y-0.5 text-xs text-muted-foreground">
                  <div className="flex justify-between"><span>Subtotal</span><span>${pedidoResumen.base.toFixed(2)}</span></div>
                  {pedidoResumen.descuentos > 0 && <div className="flex justify-between"><span>Descuentos</span><span>- ${pedidoResumen.descuentos.toFixed(2)}</span></div>}
                  {pedidoResumen.recargos > 0 && <div className="flex justify-between"><span>Recargos</span><span>+ ${pedidoResumen.recargos.toFixed(2)}</span></div>}
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2.5 text-sm">
                <span>Pagado</span><b className="tabular-nums">${paymentsEquivalenciaSum.toFixed(2)}</b>
              </div>
              <div className="flex items-start justify-between border-t border-border pt-2.5 text-sm">
                <span>Falta pagar{remaining !== null && enBs(remaining) && <small className="block text-[11.5px] text-muted-foreground">{enBs(remaining)}</small>}</span>
                <b className={`text-lg tabular-nums ${faltaRojo ? 'text-red-700' : 'text-green-700'}`}>${remaining !== null ? remaining.toFixed(2) : '—'}</b>
              </div>
              {bankCurrencyAmount !== null && bankTasa && !isBsFamily(bankTasa.simbolo) && (
                <p className="text-xs text-muted-foreground">En la moneda del banco ({bankTasa.simbolo}): <b className="text-foreground">{bankCurrencyAmount.toFixed(2)}</b></p>
              )}
              <div className="mt-1 hidden flex-col gap-2 lg:flex">{botones}</div>
              <p className="hidden text-center text-[11.5px] text-muted-foreground lg:block">Al guardar, el pedido queda pagado y pasa a Producción.</p>
            </aside>
          )}
        </div>
        )}

        {showSuccess && (
          <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-50">
            <div className="bg-white/90 p-6 rounded-full shadow-lg flex items-center justify-center animate-pulse">
              <svg className="w-16 h-16 text-green-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {loading && (
          <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center transition-all duration-500 animate-in fade-in">
            <div className="bg-card p-8 rounded-2xl shadow-2xl flex flex-col items-center border border-border scale-100 animate-in zoom-in-95 duration-300">
              <Loader2 className="w-10 h-10 text-foreground animate-spin" />
              <div className="mt-6 font-bell-mt text-xl">Procesando pago</div>
              <div className="mt-2 text-sm text-muted-foreground flex flex-col items-center gap-1">
                <span>Verificando información y completando el pedido...</span>
                <span className="text-xs">Esto puede tomar unos segundos</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Teléfono y tablet: lo que falta pagar y el botón, fijos abajo (Cashea tiene el suyo) */}
      <div className={`sticky bottom-0 z-20 border-t border-border bg-card px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden ${paymentMode === 'cashea' ? 'hidden' : ''}`}>
        <div className="mb-2 flex justify-between text-[13px]">
          <span>Falta pagar</span>
          <b className={faltaRojo ? 'text-red-700' : 'text-green-700'}>${remaining !== null ? remaining.toFixed(2) : '—'}{remaining !== null && enBs(remaining) ? ` · ${enBs(remaining)}` : ''}</b>
        </div>
        <div className="flex flex-col gap-2">{botones}</div>
      </div>
    </div>
  );
}
