// Registrar pago → "Cashea" (maqueta aprobada maquetas/estilo-nuevo/panel-cashea-pago.html, 2026-12-12).
// 1) La inicial que pagó el cliente (banco, forma, monto, referencia, fecha).
//    "Sin inicial (promoción)": a veces Cashea no la pide; entonces Cashea paga todo (2026-12-16).
// 2) Lo que paga Cashea: se calcula solo (total − lo ya pagado − inicial); cuotas (3 o 6) y N.º de orden.
// El servidor vuelve a calcular la parte de Cashea al guardar; aquí solo se muestra.
// "El cliente paga aparte" (2026-12-23): los recargos del pedido (delivery, bolsa...) que marque se cobran con un
// pago normal y no entran en la inicial ni en lo que financia Cashea. Solo los recargos que ya tiene el pedido.
// "Lo pagó junto con la inicial" (marcada al abrir si hay inicial): una sola transferencia; se escribe lo que pagó en
// total y el servidor separa lo de aparte (mismo banco, forma y referencia; los dos pagos quedan unidos).
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { getPedidoVenta, setDescuentoMayorPedido } from '@/integrations/api';
import { toast } from 'sonner';

type Forma = { id: number; nombre: string };
type Banco = { id: number; nombre: string; moneda?: string | null; formas_pago?: Forma[] };

export type DatosCashea = {
  inicial: { banco_id: number; forma_pago_id: number; monto: number; referencia: string; fecha_transaccion: string } | null;
  sin_inicial: boolean;
  aparte?: { banco_id?: number; forma_pago_id?: number; monto?: number; referencia?: string; fecha_transaccion?: string; ajuste_ids: number[]; junto?: boolean } | null;
  cuotas: 3 | 6;
  orden: string;
};

export type Recargo = { id?: number; motivo?: string; monto_aplicado?: number };

type Props = {
  pedidoId: number;
  pedido: any;
  bancos: Banco[];
  formasGlobales: Forma[];
  pagadoAntes: number; // pagos ya registrados en el pedido, en $
  recargos?: Recargo[]; // recargos del pedido (monto_aplicado en $)
  loading: boolean;
  error: string | null;
  onGuardar: (datos: DatosCashea) => void;
  onPedidoActualizado?: (pedido: any) => void;
};

const MORADO = '#5b3fa0';
const esBs = (m?: string | null) => /^(BS|VES|VEF)/i.test(String(m || '').trim());
const leerNumero = (t: string) => {
  const s = String(t || '').trim();
  if (!s) return 0;
  // "22.472,40", "22472.40", "22472,4" o "22.472" (miles con punto)
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.'))
    : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
  return Number.isFinite(n) ? n : 0;
};
const usd = (n: number) => `$${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const bs = (n: number) => `Bs ${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const hoy = () => new Date().toLocaleDateString('en-CA');

export function totalDePedido(p: any): number {
  const t = Number(p?.total_final ?? p?.total ?? p?.monto_total ?? p?.total_pedido ?? 0);
  return Number.isFinite(t) ? r2(t) : 0;
}

export default function CasheaPago({ pedidoId, pedido, bancos, formasGlobales, pagadoAntes, recargos = [], loading, error, onGuardar, onPedidoActualizado }: Props) {
  const [ped, setPed] = useState<any>(pedido);
  useEffect(() => { setPed(pedido); }, [pedido]);

  // La inicial va al banco donde pagó el cliente: Bancamiga de primero si existe
  const bancoInicial = useMemo(() => bancos.find((b) => /bancamiga/i.test(b.nombre)) || bancos[0] || null, [bancos]);
  const [bancoId, setBancoId] = useState<number | null>(bancoInicial?.id ?? null);
  useEffect(() => { if (bancoId == null && bancoInicial) setBancoId(bancoInicial.id); }, [bancoInicial, bancoId]);
  const banco = bancos.find((b) => b.id === bancoId) || null;
  const formas = (banco?.formas_pago && banco.formas_pago.length > 0) ? banco.formas_pago : formasGlobales;
  const [formaId, setFormaId] = useState<number | null>(null);
  useEffect(() => {
    if (!formas.length) { setFormaId(null); return; }
    if (formaId && formas.some((f) => f.id === formaId)) return;
    setFormaId((formas.find((f) => /m[oó]vil/i.test(f.nombre)) || formas[0]).id);
  }, [bancoId, formas, formaId]);

  const [sinInicial, setSinInicial] = useState(false);
  const [monto, setMonto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [fecha, setFecha] = useState(hoy());
  const [cuotas, setCuotas] = useState<3 | 6 | null>(null);
  const [orden, setOrden] = useState('');
  const [quitandoMayor, setQuitandoMayor] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  // El cliente paga aparte: recargos con id y monto, todos marcados al abrir
  const listaRecargos = useMemo(() => recargos.filter((r) => Number(r.id) > 0 && Number(r.monto_aplicado) > 0)
    .map((r) => ({ id: Number(r.id), motivo: String(r.motivo || '').trim() || 'Recargo', usd: r2(Number(r.monto_aplicado)) })), [recargos]);
  const [marcados, setMarcados] = useState<number[]>([]);
  const clavesRecargos = listaRecargos.map((r) => r.id).join(',');
  useEffect(() => { setMarcados(listaRecargos.map((r) => r.id)); }, [clavesRecargos]); // eslint-disable-line react-hooks/exhaustive-deps
  const [bancoApId, setBancoApId] = useState<number | null>(bancoInicial?.id ?? null);
  useEffect(() => { if (bancoApId == null && bancoInicial) setBancoApId(bancoInicial.id); }, [bancoInicial, bancoApId]);
  const bancoAp = bancos.find((b) => b.id === bancoApId) || null;
  const formasAp = (bancoAp?.formas_pago && bancoAp.formas_pago.length > 0) ? bancoAp.formas_pago : formasGlobales;
  const [formaApId, setFormaApId] = useState<number | null>(null);
  useEffect(() => {
    if (!formasAp.length) { setFormaApId(null); return; }
    if (formaApId && formasAp.some((f) => f.id === formaApId)) return;
    setFormaApId((formasAp.find((f) => /m[oó]vil/i.test(f.nombre)) || formasAp[0]).id);
  }, [bancoApId, formasAp, formaApId]);
  const [montoAp, setMontoAp] = useState('');
  const [montoApEscrito, setMontoApEscrito] = useState(false); // si lo corrigió a mano, ya no se recalcula
  const [referenciaAp, setReferenciaAp] = useState('');
  const [junto, setJunto] = useState(true); // lo de aparte vino en la misma transferencia que la inicial

  const tasa = Number(ped?.tasa_cambio_monto) > 1 ? Number(ped.tasa_cambio_monto) : 0;
  const enBs = esBs(banco?.moneda);
  const total = totalDePedido(ped);
  const montoN = leerNumero(monto);
  // Junto: el monto escrito es lo que pagó en total (inicial + aparte); lo de aparte son los recargos marcados
  const pagadoUsd = sinInicial ? 0 : r2(enBs ? (tasa > 0 ? montoN / tasa : 0) : montoN);
  const enBsAp = esBs(bancoAp?.moneda);
  const recargosMarcadosUsd = r2(listaRecargos.filter((r) => marcados.includes(r.id)).reduce((s, r) => s + r.usd, 0));
  const hayAparte = marcados.length > 0 && listaRecargos.length > 0;
  const esJunto = hayAparte && junto && !sinInicial;
  // Monto sugerido: lo marcado, en la moneda del banco (Bs con la tasa del pedido)
  useEffect(() => {
    if (montoApEscrito) return;
    const sug = enBsAp ? (tasa > 0 ? r2(recargosMarcadosUsd * tasa) : 0) : recargosMarcadosUsd;
    setMontoAp(sug > 0 ? sug.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
  }, [recargosMarcadosUsd, enBsAp, tasa, montoApEscrito]);
  const montoApN = leerNumero(montoAp);
  const aparteUsd = !hayAparte ? 0 : esJunto ? recargosMarcadosUsd : r2(enBsAp ? (tasa > 0 ? montoApN / tasa : 0) : montoApN);
  const inicialUsd = esJunto ? r2(Math.max(0, pagadoUsd - aparteUsd)) : pagadoUsd;
  const aparteEnBancoInicial = enBs ? r2(recargosMarcadosUsd * tasa) : recargosMarcadosUsd;
  const formaApNombre = formasAp.find((f) => f.id === formaApId)?.nombre || '';
  const financiado = r2(Math.max(0, total - pagadoAntes - inicialUsd - aparteUsd));
  const marcar = (id: number) => { setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id])); setMontoApEscrito(false); setAviso(null); };
  const descuentoMayor = r2(Number(ped?.descuento_mayor ?? 0));

  const quitarMayor = async () => {
    if (quitandoMayor) return;
    setQuitandoMayor(true);
    try {
      await setDescuentoMayorPedido(pedidoId, false);
      const fresh = await getPedidoVenta(pedidoId);
      setPed(fresh);
      if (onPedidoActualizado) onPedidoActualizado(fresh);
      toast.success('Descuento al mayor quitado');
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo quitar el descuento al mayor');
    } finally {
      setQuitandoMayor(false);
    }
  };

  const guardar = () => {
    setAviso(null);
    if (descuentoMayor > 0) return setAviso('Quita primero el descuento al mayor: con Cashea no aplica.');
    if (!sinInicial) {
      if (!bancoId) return setAviso('Elige el banco de la inicial.');
      if (!formaId) return setAviso('Elige la forma de pago de la inicial.');
      if (!(montoN > 0)) return setAviso(esJunto ? 'Escribe el total que pagó (inicial + aparte).' : 'Escribe el monto de la inicial. Si no pagó inicial, toca "Sin inicial".');
      if (esJunto && !(inicialUsd > 0)) return setAviso('Lo que pagó no alcanza para lo de aparte: escribe el monto completo del pago (inicial + aparte).');
      if (!referencia.trim()) return setAviso('Escribe la referencia de la inicial.');
    }
    if (hayAparte && !esJunto) {
      if (!bancoApId) return setAviso('Elige el banco de lo que paga aparte.');
      if (!formaApId) return setAviso('Elige la forma de pago de lo que paga aparte.');
      if (!(montoApN > 0)) return setAviso('Escribe el monto de lo que paga aparte.');
      if (!/efect/i.test(formaApNombre) && !referenciaAp.trim()) return setAviso('Escribe la referencia de lo que paga aparte.');
      if (aparteUsd > recargosMarcadosUsd + 0.5) return setAviso(`Lo que paga aparte (${usd(aparteUsd)}) es más que los recargos marcados (${usd(recargosMarcadosUsd)}).`);
    }
    if (!cuotas) return setAviso('Elige en cuántas cuotas paga el cliente (3 o 6).');
    if (!(financiado > 0)) return setAviso(sinInicial ? 'El pedido ya está pagado: no queda nada para Cashea.' : 'La inicial ya cubre el total: regístralo como Pago único.');
    let fechaTx = new Date().toISOString();
    try {
      const ahora = new Date();
      const hh = String(ahora.getHours()).padStart(2, '0');
      const mm = String(ahora.getMinutes()).padStart(2, '0');
      fechaTx = new Date(`${fecha}T${hh}:${mm}:00`).toISOString();
    } catch { /* fecha de hoy */ }
    onGuardar({
      sin_inicial: sinInicial,
      inicial: sinInicial ? null : { banco_id: bancoId!, forma_pago_id: formaId!, monto: r2(montoN), referencia: referencia.trim(), fecha_transaccion: fechaTx },
      aparte: !hayAparte ? null
        : esJunto ? { junto: true, ajuste_ids: marcados }
        : { banco_id: bancoApId!, forma_pago_id: formaApId!, monto: r2(montoApN), referencia: referenciaAp.trim(), fecha_transaccion: fechaTx, ajuste_ids: marcados },
      cuotas,
      orden: orden.trim(),
    });
  };

  const campo = 'mt-1 h-11 w-full rounded-[11px] border border-input bg-background px-3 text-sm outline-none focus:border-foreground disabled:opacity-60';
  const etiqueta = 'block text-[12.5px] font-semibold text-foreground';
  const paso = (n: number, titulo: string, sub: string, morado = false) => (
    <div className="mb-3 flex items-center gap-2.5">
      <b className="grid h-6 w-6 flex-none place-items-center rounded-full text-xs text-white" style={{ background: morado ? MORADO : '#2b2622' }}>{n}</b>
      <div><h4 className="text-[14.5px] font-semibold leading-tight">{titulo}</h4><small className="block text-xs text-muted-foreground">{sub}</small></div>
    </div>
  );

  const boton = (
    <Button onClick={guardar} disabled={loading || quitandoMayor} className="h-12 w-full rounded-xl bg-foreground text-[15px] text-white hover:bg-black">
      {loading ? 'Procesando...' : 'Guardar pago'}
    </Button>
  );

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-5">
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          {(error || aviso) && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{aviso || error}</div>}

          {descuentoMayor > 0 && (
            <div className="mb-4 flex flex-col gap-3 rounded-[14px] border border-[#ecd9ae] bg-[#fbf1dc] px-3.5 py-3 text-[13px] sm:flex-row sm:items-start">
              <div className="flex-1">
                <b className="block">Este pedido tiene descuento al mayor ({usd(descuentoMayor)})</b>
                Con Cashea no aplica. Al quitarlo el total pasa de {usd(total)} a {usd(r2(total + descuentoMayor))}.
              </div>
              <Button onClick={quitarMayor} disabled={quitandoMayor || loading} className="h-9 rounded-[9px] bg-foreground px-3.5 text-[12.5px] text-white hover:bg-black">
                {quitandoMayor ? 'Quitando...' : 'Quitar descuento'}
              </Button>
            </div>
          )}

          {listaRecargos.length > 0 && (<>
          {paso(1, 'El cliente paga aparte', 'Lo marcado no entra en Cashea: se cobra como un pago normal')}
          <div className="flex flex-col gap-2">
            {listaRecargos.map((r) => {
              const on = marcados.includes(r.id);
              return (
                <label key={r.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-[11px] border px-3 py-2 text-sm transition ${on ? 'border-foreground bg-muted' : 'border-input bg-background'}`}>
                  <input type="checkbox" className="h-5 w-5 flex-none accent-[#2b2622]" checked={on} onChange={() => marcar(r.id)} disabled={loading} />
                  <span className="min-w-0 flex-1 font-semibold">{r.motivo}</span>
                  <span className="text-right tabular-nums"><b>{usd(r.usd)}</b>{tasa > 0 && <small className="block text-[11.5px] text-muted-foreground">{bs(r.usd * tasa)}</small>}</span>
                </label>
              );
            })}
          </div>
          {hayAparte && !sinInicial && (
            <label className={`mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-[11px] border px-3 py-2.5 text-sm transition ${junto ? 'border-[#a8874a] bg-[#fbf6ec]' : 'border-input bg-background'}`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 flex-none accent-[#2b2622]" checked={junto} onChange={() => { setJunto((j) => !j); setAviso(null); }} disabled={loading} />
              <span><b>Lo pagó junto con la inicial (un solo pago)</b>
                <small className="block text-[12px] text-muted-foreground">Misma transferencia y misma referencia: escribe abajo, en "Total que pagó", el monto completo del pago.</small></span>
            </label>
          )}
          {hayAparte && esJunto ? (
            <p className="mt-2.5 text-[13px] text-muted-foreground">Aparte → <b className="text-foreground">{usd(aparteUsd)}</b>{tasa > 0 ? ` (${bs(aparteUsd * tasa)})` : ''}, con el banco, la forma y la referencia de la inicial.</p>
          ) : hayAparte ? (<>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={etiqueta}>Banco</label>
              <select className={campo} value={bancoApId ?? ''} onChange={(e) => { setBancoApId(e.target.value ? Number(e.target.value) : null); setMontoApEscrito(false); }} disabled={loading}>
                <option value="">-- Selecciona banco --</option>
                {bancos.map((b) => (<option key={b.id} value={b.id}>{b.nombre}</option>))}
              </select>
            </div>
            <div>
              <label className={etiqueta}>Forma de pago</label>
              <select className={campo} value={formaApId ?? ''} onChange={(e) => setFormaApId(e.target.value ? Number(e.target.value) : null)} disabled={loading}>
                <option value="">-- Selecciona forma --</option>
                {formasAp.map((f) => (<option key={f.id} value={f.id}>{f.nombre}</option>))}
              </select>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={etiqueta}>Monto ({enBsAp ? 'Bs' : bancoAp?.moneda || '$'})</label>
              <input className={campo} inputMode="decimal" value={montoAp} onChange={(e) => { setMontoAp(e.target.value); setMontoApEscrito(true); }} disabled={loading} placeholder="0,00" />
            </div>
            <div>
              <label className={etiqueta}>Referencia {!/efect/i.test(formaApNombre) && <span className="font-medium text-red-700">(requerida)</span>}</label>
              <input className={campo} value={referenciaAp} onChange={(e) => setReferenciaAp(e.target.value)} disabled={loading} placeholder="Nº de la operación" />
            </div>
          </div>
          <p className="mt-2.5 text-[13px] text-muted-foreground">
            Paga aparte → equivale a <b className="text-foreground">{usd(aparteUsd)}</b>{enBsAp ? ' con la tasa del pedido' : ''}.
            {enBsAp && !(tasa > 0) && <span className="text-red-700"> El pedido no tiene tasa.</span>}
          </p>
          </>) : (
            <p className="mt-2.5 text-[13px] text-muted-foreground">Nada marcado: los recargos entran en Cashea.</p>
          )}
          <hr className="my-[18px] border-0 border-t border-dashed border-border" />
          </>)}

          {paso(listaRecargos.length > 0 ? 2 : 1, 'Inicial que pagó el cliente', sinInicial ? 'Cashea paga el pedido completo' : 'Entra al banco como cualquier pago')}
          <div className="mb-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Inicial">
            {([[false, 'Pagó inicial', ''], [true, 'Sin inicial', 'promoción']] as const).map(([v, t, sub]) => (
              <button key={t} type="button" role="radio" aria-checked={sinInicial === v} onClick={() => { setSinInicial(v); setAviso(null); }} disabled={loading}
                className={`h-11 rounded-[11px] border px-2 text-sm font-semibold leading-tight transition ${sinInicial === v ? 'border-foreground bg-foreground text-white' : 'border-input bg-background text-foreground hover:border-foreground'}`}>
                {t}{sub && <span className="font-normal opacity-80"> ({sub})</span>}
              </button>
            ))}
          </div>
          {!sinInicial && (<>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={etiqueta}>Banco</label>
              <select className={campo} value={bancoId ?? ''} onChange={(e) => setBancoId(e.target.value ? Number(e.target.value) : null)} disabled={loading}>
                <option value="">-- Selecciona banco --</option>
                {bancos.map((b) => (<option key={b.id} value={b.id}>{b.nombre}</option>))}
              </select>
            </div>
            <div>
              <label className={etiqueta}>Forma de pago</label>
              <select className={campo} value={formaId ?? ''} onChange={(e) => setFormaId(e.target.value ? Number(e.target.value) : null)} disabled={loading}>
                <option value="">-- Selecciona forma --</option>
                {formas.map((f) => (<option key={f.id} value={f.id}>{f.nombre}</option>))}
              </select>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
            <div>
              <label className={etiqueta}>{esJunto ? 'Total que pagó' : 'Monto de la inicial'} ({enBs ? 'Bs' : banco?.moneda || '$'})</label>
              <input className={campo} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} disabled={loading} placeholder="0,00" />
            </div>
            <div>
              <label className={etiqueta}>Referencia <span className="font-medium text-red-700">(requerida)</span></label>
              <input className={campo} value={referencia} onChange={(e) => setReferencia(e.target.value)} disabled={loading} placeholder="Nº de la operación" />
            </div>
            <div>
              <label className={etiqueta}>Fecha</label>
              <input type="date" className={campo} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={loading} />
            </div>
          </div>
          <p className="mt-2.5 text-[13px] text-muted-foreground">
            {esJunto && montoN > 0
              ? <>Pagó <b className="text-foreground">{usd(pagadoUsd)}</b> = aparte <b className="text-foreground">{usd(aparteUsd)}</b> ({enBs ? bs(aparteEnBancoInicial) : usd(aparteEnBancoInicial)}) + inicial <b className="text-foreground">{usd(inicialUsd)}</b>{enBs ? ' con la tasa del pedido' : ''}.</>
              : <>Inicial → equivale a <b className="text-foreground">{usd(inicialUsd)}</b>{enBs ? ' con la tasa del pedido' : ''}.</>}
            {enBs && !(tasa > 0) && <span className="text-red-700"> El pedido no tiene tasa.</span>}
          </p>
          </>)}

          <hr className="my-[18px] border-0 border-t border-dashed border-border" />

          {paso(listaRecargos.length > 0 ? 3 : 2, 'Lo que paga Cashea', sinInicial ? (hayAparte ? 'Se calcula solo: lo que falta, sin lo que paga aparte' : 'Se calcula solo: todo lo que falta del pedido') : (hayAparte ? 'Se calcula solo: total − lo que paga aparte − inicial' : 'Se calcula solo: total del pedido − inicial'), true)}
          <div className="rounded-[14px] border border-[#e3daf6] bg-[#f6f2fd] px-4 py-3.5">
            <div className="font-bell-mt text-[30px] leading-none" style={{ color: '#3f2a80' }}>
              {usd(financiado)}{tasa > 0 && <small className="ml-1.5 font-sans text-xs text-[#6f5fa3]">{bs(financiado * tasa)}</small>}
            </div>
            <p className="mt-1 text-[12.5px] text-[#5d5180]">Queda <b>por cobrar a Cashea</b>. Llega al banco con el depósito de la semana.</p>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={etiqueta}>Cuotas <span className="font-medium text-red-700">(requerida)</span></label>
              <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cuotas">
                {([3, 6] as const).map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={cuotas === n} onClick={() => setCuotas(n)} disabled={loading}
                    className={`h-11 rounded-[11px] border text-sm font-semibold transition ${cuotas === n ? 'text-white' : 'border-input bg-background text-foreground hover:border-foreground'}`}
                    style={cuotas === n ? { background: MORADO, borderColor: MORADO } : undefined}>
                    {n} cuotas
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className={etiqueta}>N.º de orden de Cashea <span className="font-medium text-muted-foreground">(opcional)</span></label>
              <input className={campo} value={orden} onChange={(e) => setOrden(e.target.value)} disabled={loading} placeholder="Ej. 8841203" />
              <p className="mt-1 text-[11.5px] text-muted-foreground">Sirve para buscarla en el reporte de Cashea.</p>
            </div>
          </div>
        </div>

        <aside className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total del pedido</p>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className="font-bell-mt text-[36px] leading-none">{usd(total)}</span>
            {tasa > 0 && <span className="text-sm text-muted-foreground">{bs(total * tasa)}</span>}
          </div>
          {pagadoAntes > 0.009 && (
            <div className="flex justify-between border-t border-border pt-2.5 text-sm"><span>Ya pagado</span><b className="tabular-nums">{usd(pagadoAntes)}</b></div>
          )}
          {hayAparte && (
            <div className="flex justify-between border-t border-border pt-2.5 text-sm">
              <span>Paga aparte<small className="block text-[11.5px] text-muted-foreground">{listaRecargos.filter((r) => marcados.includes(r.id)).map((r) => r.motivo).join(' · ')}{esJunto ? ' · junto con la inicial' : bancoAp ? ` · ${bancoAp.nombre}` : ''}</small></span>
              <b className="tabular-nums">{usd(aparteUsd)}</b>
            </div>
          )}
          <div className="flex justify-between border-t border-border pt-2.5 text-sm">
            <span>Inicial<small className="block text-[11.5px] text-muted-foreground">{sinInicial ? 'Sin inicial (promoción)' : <>{banco ? banco.nombre : '—'}{formaId ? ` · ${formas.find((f) => f.id === formaId)?.nombre || ''}` : ''}</>}</small></span>
            <b className="tabular-nums">{usd(inicialUsd)}</b>
          </div>
          <div className="flex justify-between border-t border-border pt-2.5 text-sm">
            <span>Lo paga Cashea<small className="block text-[11.5px] text-muted-foreground">Por cobrar{cuotas ? ` · ${cuotas} cuotas` : ''}</small></span>
            <b className="tabular-nums" style={{ color: MORADO }}>{usd(financiado)}</b>
          </div>
          <div className="flex justify-between border-t border-border pt-2.5 text-sm">
            <span>Falta pagar</span><b className="tabular-nums text-green-700">$0,00</b>
          </div>
          <div className="mt-1 hidden lg:block">{boton}</div>
          <p className="hidden text-center text-[11.5px] text-muted-foreground lg:block">{(() => { const n = (sinInicial ? 1 : 2) + (hayAparte ? 1 : 0); return n === 1 ? 'Queda un pago (el de Cashea)' : n === 2 ? 'Quedan dos pagos' : esJunto ? 'Quedan tres pagos (dos unidos: el mismo pago del cliente)' : 'Quedan tres pagos'; })()} en el pedido y el pedido pasa a Producción.</p>
        </aside>
      </div>

      {/* Teléfono y tablet: el botón fijo abajo */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-4 border-t border-border bg-card px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5 sm:-mx-5 lg:hidden">
        <div className="mb-2 flex justify-between text-[13px]"><span>{[hayAparte ? 'Aparte' : '', sinInicial ? '' : 'Inicial', 'Cashea'].filter(Boolean).join(' + ')} {hayAparte || !sinInicial ? 'cubren' : 'cubre'} el total</span><b className="text-green-700">Falta $0,00</b></div>
        {boton}
      </div>
    </>
  );
}
