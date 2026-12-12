// Finanzas → Pagos → "Por cobrar a Cashea" (maqueta aprobada maquetas/estilo-nuevo/panel-cashea-cobro.html, 2026-12-12).
// Lo que Cashea debe por semana (lunes a domingo). "Llegó el depósito" (solo con Contabilidad) guarda lo que llegó
// al banco y anota la comisión en Contabilidad; lo que falte sigue por cobrar ("Cobrada en parte", p. ej. 6 cuotas).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getBancos, registrarDepositoCashea, deshacerDepositoCashea } from '@/integrations/api';

export const MORADO = '#5b3fa0';

type PedidoCashea = {
  pago_id: number; pedido_id: number | null; cliente: string | null; dia: string; cuotas: number | null; orden: string | null;
  monto: number; inicial: { moneda: string; monto: number }[]; cancelado: boolean;
};
type Deposito = {
  id: number; fecha: string; banco_id: number | null; banco: string | null; moneda: string; monto: number; tasa: number | null;
  monto_usd: number; comision_usd: number; referencia: string; registro: string | null;
};
export type Semana = {
  semana: string; hasta: string; texto: string; estado: 'curso' | 'esperando' | 'tarde' | 'parcial' | 'cobrada' | 'sin_deuda';
  llega: { martes: string; miercoles: string }; debia: number; llego: number; comision: number; pendiente: number;
  pedidos_cantidad: number; cancelados: number; pedidos: PedidoCashea[]; depositos: Deposito[];
};
export type DatosCashea = {
  hoy: string;
  resumen: { debe: number; semanas_sin_depositar: number; pedidos_por_cobrar: number; depositado_mes: number; comision_mes: number; comision_mes_pct: number | null };
  semanas: Semana[];
  cuenta?: { banco_id: number; forma_pago_id: number };
};

const nf = (n: number, dec = 2) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const usd = (n: number) => `$${nf(n)}`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const corto = (f: string) => { const [, m, d] = f.split('-').map(Number); return `${d} ${MESES[m - 1]}`; };
const conDia = (f: string) => { const [y, m, d] = f.split('-').map(Number); return `${DIAS[new Date(y, m - 1, d).getDay()]} ${d}`; };
const leerNumero = (t: string) => {
  const s = String(t || '').trim();
  if (!s) return 0;
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.'))
    : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
  return Number.isFinite(n) ? n : 0;
};
const esBs = (m?: string | null) => /^(BS|VES|VEF)/i.test(String(m || '').trim());

function Etiqueta({ s }: { s: Semana }) {
  const base = 'mt-1 inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold';
  if (s.estado === 'curso') return <span className={`${base} bg-muted text-muted-foreground`}>Semana en curso · se deposita {conDia(s.llega.martes)} o {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'esperando') return <span className={`${base} bg-[#f1ecfb] text-[#5b3fa0]`}>Esperando depósito · llega {conDia(s.llega.martes)} o {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'tarde') return <span className={`${base} bg-[#fbf1dc] text-[#9a6a12]`}>Esperando depósito · debió llegar el {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'parcial') return <span className={`${base} bg-[#f1ecfb] text-[#5b3fa0]`}>Cobrada en parte · faltan {usd(s.pendiente)}</span>;
  if (s.estado === 'cobrada') return <span className={`${base} bg-[#e8f3ec] text-[#2f7a4b]`}>Cobrada el {corto(s.depositos[0]?.fecha || s.hasta)}</span>;
  return <span className={`${base} bg-muted text-muted-foreground`}>Sin deuda (pedidos cancelados)</span>;
}

export default function CasheaCobro({ datos, puedeDepositar, onCambio }: { datos: DatosCashea; puedeDepositar: boolean; onCambio: () => void }) {
  const navigate = useNavigate();
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({});
  const [verCobradas, setVerCobradas] = useState(false);
  const [semanaDep, setSemanaDep] = useState<Semana | null>(null);
  const [deshaciendo, setDeshaciendo] = useState<number | null>(null);

  const r = datos.resumen;
  const pendientes = datos.semanas.filter((s) => s.estado !== 'cobrada' && s.estado !== 'sin_deuda');
  const cobradas = datos.semanas.filter((s) => s.estado === 'cobrada' || s.estado === 'sin_deuda');
  const visibles = verCobradas ? [...pendientes, ...cobradas] : [...pendientes, ...cobradas.slice(0, 4)];

  const deshacer = async (d: Deposito) => {
    if (!window.confirm(`¿Deshacer el depósito del ${corto(d.fecha)}? La semana vuelve a quedar por cobrar y la comisión sale de Contabilidad.`)) return;
    setDeshaciendo(d.id);
    try {
      await deshacerDepositoCashea(d.id);
      toast.success('Depósito deshecho');
      onCambio();
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo deshacer el depósito');
    } finally {
      setDeshaciendo(null);
    }
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
        <Card><CardContent className="p-4">
          <p className="text-[11.5px] font-medium text-muted-foreground">Cashea te debe</p>
          <p className="mt-0.5 whitespace-nowrap font-bell-mt text-[22px] leading-tight md:text-[27px]" style={{ color: '#3f2a80' }}>{usd(r.debe)}</p>
          <p className="text-xs text-muted-foreground">{r.pedidos_por_cobrar} pedido{r.pedidos_por_cobrar === 1 ? '' : 's'}{r.semanas_sin_depositar ? ` · ${r.semanas_sin_depositar} semana${r.semanas_sin_depositar === 1 ? '' : 's'} sin depositar` : ''}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-[11.5px] font-medium text-muted-foreground">Depositó este mes</p>
          <p className="mt-0.5 whitespace-nowrap font-bell-mt text-[22px] leading-tight md:text-[27px]">{usd(r.depositado_mes)}</p>
          <p className="text-xs text-muted-foreground">lo que llegó a los bancos</p>
        </CardContent></Card>
        <Card className="col-span-2 md:col-span-1"><CardContent className="p-4">
          <p className="text-[11.5px] font-medium text-muted-foreground">Comisión de Cashea este mes</p>
          <p className="mt-0.5 whitespace-nowrap font-bell-mt text-[22px] leading-tight md:text-[27px]">{usd(r.comision_mes)}</p>
          <p className="text-xs text-muted-foreground">{r.comision_mes_pct != null ? `${nf(r.comision_mes_pct, 1)} % de lo cobrado · ` : ''}va a Contabilidad</p>
        </CardContent></Card>
      </div>

      {datos.semanas.length === 0 && (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Todavía no hay pagos con Cashea. Se registran en el pedido: Registrar pago → Cashea.</CardContent></Card>
      )}

      {visibles.map((s) => {
        const abierta = !!abiertas[s.semana];
        const puedeMarcar = puedeDepositar && s.estado !== 'curso' && s.pendiente > 0.009;
        return (
          <Card key={s.semana} className="overflow-hidden">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setAbiertas((a) => ({ ...a, [s.semana]: !abierta }))}
              onKeyDown={(e) => { if (e.key === 'Enter') setAbiertas((a) => ({ ...a, [s.semana]: !abierta })); }}
              className="relative flex cursor-pointer flex-wrap items-center gap-3 p-4 pr-11 md:pr-4"
            >
              <div className="w-full min-w-0 md:w-auto md:flex-1">
                <p className="text-[14.5px] font-semibold">Semana {s.texto}</p>
                <p className="text-[12.5px] text-muted-foreground">
                  {s.pedidos_cantidad} pedido{s.pedidos_cantidad === 1 ? '' : 's'} con Cashea{s.cancelados ? ` · ${s.cancelados} cancelado${s.cancelados === 1 ? '' : 's'}` : ''}
                </p>
                <Etiqueta s={s} />
              </div>
              <div className="flex items-baseline gap-2 md:block md:text-right">
                <p className="font-bell-mt text-[22px] leading-tight">{usd(s.estado === 'parcial' ? s.pendiente : s.debia)}</p>
                <p className="text-xs text-muted-foreground">{s.estado === 'cobrada' || s.estado === 'sin_deuda' ? 'se debía' : s.estado === 'parcial' ? `por cobrar de ${usd(s.debia)}` : 'por cobrar'}</p>
              </div>
              {puedeMarcar && (
                <div className="w-full md:w-auto">
                  <Button className="h-9 w-full rounded-[9px] bg-foreground text-[12.5px] text-white hover:bg-black md:w-auto" onClick={(e) => { e.stopPropagation(); setSemanaDep(s); }}>
                    Llegó el depósito
                  </Button>
                </div>
              )}
              <ChevronDown className={`absolute right-4 top-5 h-[18px] w-[18px] text-muted-foreground transition md:static ${abierta ? 'rotate-180' : ''}`} />
            </div>

            {s.depositos.length > 0 && (
              <div className="border-t border-border bg-[#e8f3ec] px-4 py-2.5 text-[13px]">
                {s.depositos.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-0.5">
                    <span>{corto(d.fecha)}: llegó <b>{d.moneda === 'Bs' ? `Bs ${nf(d.monto)}` : usd(d.monto)}</b>{d.banco ? ` a ${d.banco}` : ''}</span>
                    {d.moneda === 'Bs' && d.tasa ? <span>Tasa de Cashea <b>{nf(d.tasa)}</b> → <b>{usd(d.monto_usd)}</b></span> : null}
                    <span>Comisión <b>{usd(d.comision_usd)}</b></span>
                    {puedeDepositar && (
                      <button type="button" disabled={deshaciendo === d.id} onClick={() => deshacer(d)} className="text-xs font-semibold text-[#b3261e] underline-offset-2 hover:underline disabled:opacity-50">
                        {deshaciendo === d.id ? 'Deshaciendo...' : 'Deshacer'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {abierta && (
              <div className="border-t border-border bg-[#fdfbf7]">
                {s.pedidos.map((p) => (
                  <button key={p.pago_id} type="button" onClick={() => p.pedido_id && navigate(`/pedidos?pedido=${p.pedido_id}`)}
                    className="flex w-full justify-between gap-3 border-b border-[#f0e9de] px-4 py-2.5 text-left text-[13px] last:border-0 hover:bg-[#fbf7f0]">
                    <span className="min-w-0">
                      <b className="font-semibold">N.º {p.pedido_id} · {p.cliente || 'Sin nombre'}</b>
                      {p.cancelado && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#fbeceb] px-2 py-px text-[11px] font-semibold text-[#b3261e]">Pedido cancelado</span>}
                      <span className="block text-xs text-muted-foreground">
                        {corto(p.dia)}{p.cuotas ? ` · ${p.cuotas} cuotas` : ''}{p.orden ? ` · orden ${p.orden}` : ''}
                        {p.inicial.length ? ` · inicial ${p.inicial.map((i) => (i.moneda === 'Bs' ? `Bs ${nf(i.monto)}` : `${i.moneda} ${nf(i.monto)}`)).join(' + ')}` : ''}
                      </span>
                    </span>
                    <b className={`shrink-0 tabular-nums ${p.cancelado ? 'text-muted-foreground line-through' : ''}`}>{usd(p.monto)}</b>
                  </button>
                ))}
              </div>
            )}
          </Card>
        );
      })}

      {cobradas.length > 4 && (
        <Button variant="outline" className="h-11 w-full" onClick={() => setVerCobradas((v) => !v)}>
          {verCobradas ? 'Ver menos semanas cobradas' : `Ver las ${cobradas.length} semanas cobradas`}
        </Button>
      )}

      <p className="text-xs text-muted-foreground">
        Las semanas van de lunes a domingo según la fecha del pago con Cashea. Toca una semana para ver sus pedidos.
        {puedeDepositar ? ' "Llegó el depósito" cierra la semana (o una parte) y anota la comisión en Contabilidad.' : ' Marcar los depósitos lo hace quien tiene Contabilidad.'}
      </p>

      {semanaDep && <VentanaDeposito semana={semanaDep} onCerrar={() => setSemanaDep(null)} onListo={() => { setSemanaDep(null); onCambio(); }} />}
    </>
  );
}

function VentanaDeposito({ semana, onCerrar, onListo }: { semana: Semana; onCerrar: () => void; onListo: () => void }) {
  const bancosQ = useQuery<any[]>({ queryKey: ['bancos'], queryFn: getBancos, staleTime: 60_000 });
  const bancos = useMemo(() => (Array.isArray(bancosQ.data) ? bancosQ.data : []).filter((b: any) => String(b?.nombre || '').trim().toLowerCase() !== 'cashea'), [bancosQ.data]);
  const [bancoId, setBancoId] = useState<number | null>(null);
  useEffect(() => {
    if (bancoId == null && bancos.length) setBancoId((bancos.find((b: any) => /provincial/i.test(b.nombre)) || bancos[0]).id);
  }, [bancos, bancoId]);
  const banco = bancos.find((b: any) => b.id === bancoId);
  const enBs = esBs(banco?.moneda);
  const [monto, setMonto] = useState('');
  const [tasa, setTasa] = useState('');
  const [fecha, setFecha] = useState(new Date().toLocaleDateString('en-CA'));
  const [referencia, setReferencia] = useState('');
  const [comision, setComision] = useState('');
  const [comisionTocada, setComisionTocada] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const montoN = leerNumero(monto);
  const tasaN = leerNumero(tasa);
  const llegoUsd = r2(enBs ? (tasaN > 0 ? montoN / tasaN : 0) : montoN);
  const diferencia = r2(Math.max(0, semana.pendiente - llegoUsd));
  // La comisión se propone con la diferencia; si su reporte dice otra, se escribe la suya y lo demás queda por cobrar
  useEffect(() => { if (!comisionTocada) setComision(diferencia > 0 ? nf(diferencia).replace(/\./g, '') : ''); }, [diferencia, comisionTocada]);
  const comisionN = r2(leerNumero(comision));
  const quedaPorCobrar = r2(Math.max(0, semana.pendiente - llegoUsd - comisionN));
  const pasa = llegoUsd + comisionN > semana.pendiente + 0.05;

  const guardar = async () => {
    setError(null);
    if (!bancoId) return setError('Elige el banco donde llegó.');
    if (!(montoN > 0)) return setError('Escribe cuánto llegó.');
    if (enBs && !(tasaN > 0)) return setError('Escribe la tasa que usó Cashea.');
    if (pasa) return setError('Lo que llegó más la comisión pasa lo que se debe de esta semana.');
    setGuardando(true);
    try {
      await registrarDepositoCashea({ semana: semana.semana, fecha, banco_id: bancoId, monto: r2(montoN), tasa: enBs ? tasaN : null, comision_usd: comisionN, referencia: referencia.trim() });
      toast.success(quedaPorCobrar > 0.009 ? `Depósito anotado. Quedan ${usd(quedaPorCobrar)} por cobrar de esa semana.` : 'Semana cobrada. Comisión anotada en Contabilidad.');
      onListo();
    } catch (e: any) {
      setError(e?.message || 'No se pudo guardar el depósito');
    } finally {
      setGuardando(false);
    }
  };

  const campo = 'mt-1 h-11 w-full rounded-[11px] border border-input bg-card px-3 text-base outline-none focus:border-foreground md:text-sm';
  const etiqueta = 'block text-[12.5px] font-semibold text-foreground';
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-24px)] max-w-[520px] overflow-y-auto rounded-2xl bg-[#f7f2ea] p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="font-bell-mt text-[23px] font-normal">Llegó el depósito de Cashea</DialogTitle>
          <DialogDescription className="text-[13px]">
            Semana {semana.texto} · {semana.pedidos_cantidad} pedido{semana.pedidos_cantidad === 1 ? '' : 's'} · se debe <b className="text-foreground">{usd(semana.pendiente)}</b>
            {semana.estado === 'parcial' ? ` (de ${usd(semana.debia)})` : ''}
          </DialogDescription>
        </DialogHeader>
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-1 gap-3 min-[421px]:grid-cols-2">
          <div>
            <label className={etiqueta}>Banco donde llegó</label>
            <select className={campo} value={bancoId ?? ''} onChange={(e) => setBancoId(e.target.value ? Number(e.target.value) : null)}>
              {bancos.map((b: any) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
            </select>
          </div>
          <div>
            <label className={etiqueta}>Lo que llegó ({enBs ? 'Bs' : banco?.moneda || '$'})</label>
            <input className={campo} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0,00" />
          </div>
          {enBs && (
            <div>
              <label className={etiqueta}>Tasa que usó Cashea</label>
              <input className={campo} inputMode="decimal" value={tasa} onChange={(e) => setTasa(e.target.value)} placeholder="Ej. 936,35" />
              <p className="mt-1 text-[11.5px] text-muted-foreground">Viene en su reporte.</p>
            </div>
          )}
          <div>
            <label className={etiqueta}>Fecha del depósito</label>
            <input type="date" className={campo} value={fecha} max={new Date().toLocaleDateString('en-CA')} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>

        <div className="rounded-[14px] border border-border bg-card px-3.5 py-1 text-[13.5px]">
          <div className="flex justify-between border-b border-[#f0e9de] py-2"><span>Se debe</span><b>{usd(semana.pendiente)}</b></div>
          <div className="flex justify-between border-b border-[#f0e9de] py-2"><span>Llegó</span><b>{usd(llegoUsd)}</b></div>
          <div className="flex justify-between border-b border-[#f0e9de] py-2"><span>Comisión de Cashea</span><b className="text-[#b3261e]">{usd(comisionN)}{semana.pendiente > 0 && comisionN > 0 ? ` · ${nf((comisionN / semana.pendiente) * 100, 1)} %` : ''}</b></div>
          <div className="flex justify-between py-2"><span>Sigue por cobrar</span><b style={{ color: quedaPorCobrar > 0.009 ? MORADO : undefined }}>{usd(quedaPorCobrar)}</b></div>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[421px]:grid-cols-2">
          <div>
            <label className={etiqueta}>Comisión a anotar ($)</label>
            <input className={campo} inputMode="decimal" value={comision} onChange={(e) => { setComisionTocada(true); setComision(e.target.value); }} placeholder="0,00" />
            <p className="mt-1 text-[11.5px] text-muted-foreground">Cópiala de su reporte. Si es menor, lo que falta sigue por cobrar (p. ej. 6 cuotas).</p>
          </div>
          <div>
            <label className={etiqueta}>Referencia <span className="font-medium text-muted-foreground">(opcional)</span></label>
            <input className={campo} value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Nº del depósito" />
          </div>
        </div>
        <p className="text-[11.5px] text-muted-foreground">Al guardar: el dinero se ve en {banco?.nombre || 'el banco'} y la comisión se anota sola como gasto "Comisión de Cashea" en Contabilidad.</p>
        <div className="flex gap-2.5">
          <Button variant="outline" className="h-11 flex-1" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button className="h-11 flex-1 bg-foreground text-white hover:bg-black" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
