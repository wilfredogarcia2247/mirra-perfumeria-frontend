// Finanzas → Pagos → "Por cobrar a Cashea" (maqueta aprobada maquetas/estilo-nuevo/panel-cashea-cobro.html, 2026-12-12).
// Lo que Cashea debe, por partes y por la semana en que toca cobrarlas (modelo Express):
// 3 cuotas = todo en la semana de la venta; 6 cuotas = la mitad esa semana y la otra mitad 42 días después (Próximas).
// "Llegó el depósito" (solo con Contabilidad): se escribe lo que llegó; la comisión = lo que tocaba − lo que llegó,
// y se anota sola en Contabilidad. "Debería llegar ≈" usa las tarifas (5 % servicio + 4 % adelanto) solo como referencia.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getBancos, registrarDepositoCashea, deshacerDepositoCashea, getCasheaDePedido } from '@/integrations/api';

export const MORADO = '#5b3fa0';

/** Botón pequeño para abrir el pedido (la fila ya no abre el pedido: así se puede copiar el texto). */
export function IrAlPedido({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex h-7 items-center whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-[11.5px] font-semibold text-foreground hover:bg-[#f6f0e6]">
      Ir al pedido →
    </button>
  );
}

type Parte = {
  clave: string; pago_id: number; pedido_id: number | null; cliente: string | null; dia: string; cuotas: number | null; orden: string | null;
  financiado: number; inicial_usd?: number; pedido_total?: number; inicial: { moneda: string; monto: number }[]; cancelado: boolean;
  parte: number; de: number; semana: string; monto: number; esperado: number; llega_hasta: string; cobrada: string | null; deposito_id: number | null;
};
type Deposito = {
  id: number; fecha: string; banco_id: number | null; banco: string | null; moneda: string; monto: number; tasa: number | null;
  monto_usd: number; comision_usd: number; referencia: string; partes: number; registro: string | null;
};
export type Semana = {
  semana: string; hasta: string; texto: string; estado: 'proxima' | 'curso' | 'esperando' | 'tarde' | 'parcial' | 'cobrada' | 'sin_deuda';
  llega: { martes: string; miercoles: string }; debia: number; pendiente: number; esperado: number; llego: number; comision: number;
  cobrada_el: string | null; pedidos_cantidad: number; cancelados: number; segundas: number; partes: Parte[]; depositos: Deposito[];
};
export type DatosCashea = {
  hoy: string;
  tarifas?: { servicio_pct: number; adelanto_pct: number };
  resumen: {
    debe: number; vencido: number; por_llegar: number; proxima_llegada: string | null; semanas_sin_depositar: number;
    pedidos_por_cobrar: number; depositado_mes: number; comision_mes: number; comision_mes_pct: number | null;
  };
  semanas: Semana[];
  cuenta?: { banco_id: number; forma_pago_id: number };
};

const nf = (n: number, dec = 2) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const usd = (n: number) => `$${nf(n)}`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const corto = (f: string) => { const [, m, d] = f.split('-').map(Number); return `${d} ${MESES[m - 1]}`; };
const conDia = (f: string) => { const [y, m, d] = f.split('-').map(Number); return `${DIAS[new Date(y, m - 1, d).getDay()]} ${d}`; };
const conDiaMes = (f: string) => `${conDia(f)} ${MESES[Number(f.split('-')[1]) - 1]}`;
const leerNumero = (t: string) => {
  const s = String(t || '').trim();
  if (!s) return 0;
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.'))
    : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
  return Number.isFinite(n) ? n : 0;
};
const esBs = (m?: string | null) => /^(BS|VES|VEF)/i.test(String(m || '').trim());
const textoParte = (t: Pick<Parte, 'parte' | 'de'>) => (t.de > 1 ? `parte ${t.parte} de ${t.de}` : 'todo');

function Etiqueta({ s }: { s: Semana }) {
  const base = 'mt-1 inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold';
  if (s.estado === 'proxima') return <span className={`${base} border border-dashed border-[#cdbfee] bg-white text-[#5b3fa0]`}>Próxima · llega {conDia(s.llega.martes)} o {conDiaMes(s.llega.miercoles)}</span>;
  if (s.estado === 'curso') return <span className={`${base} bg-muted text-muted-foreground`}>Semana en curso · se deposita {conDia(s.llega.martes)} o {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'esperando') return <span className={`${base} bg-[#f1ecfb] text-[#5b3fa0]`}>Esperando depósito · llega {conDia(s.llega.martes)} o {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'tarde') return <span className={`${base} bg-[#fbf1dc] text-[#9a6a12]`}>Esperando depósito · debió llegar el {conDia(s.llega.miercoles)}</span>;
  if (s.estado === 'parcial') return <span className={`${base} bg-[#f1ecfb] text-[#5b3fa0]`}>Cobrada en parte · faltan {usd(s.pendiente)}</span>;
  if (s.estado === 'cobrada') return <span className={`${base} bg-[#e8f3ec] text-[#2f7a4b]`}>Cobrada el {corto(s.cobrada_el || s.depositos[0]?.fecha || s.hasta)}</span>;
  return <span className={`${base} bg-muted text-muted-foreground`}>Sin deuda (pedidos cancelados)</span>;
}

function Cifra({ titulo, valor, nota, color }: { titulo: string; valor: string; nota: string; color?: string }) {
  return (
    <Card><CardContent className="p-4">
      <p className="text-[11.5px] font-medium text-muted-foreground">{titulo}</p>
      <p className="mt-0.5 whitespace-nowrap font-bell-mt text-[22px] leading-tight md:text-[27px]" style={color ? { color } : undefined}>{valor}</p>
      <p className="text-xs text-muted-foreground">{nota}</p>
    </CardContent></Card>
  );
}

export default function CasheaCobro({ datos, puedeDepositar, onCambio }: { datos: DatosCashea; puedeDepositar: boolean; onCambio: () => void }) {
  const navigate = useNavigate();
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({});
  const [verCobradas, setVerCobradas] = useState(false);
  const [semanaDep, setSemanaDep] = useState<Semana | null>(null);
  const [deshaciendo, setDeshaciendo] = useState<number | null>(null);

  const r = datos.resumen;
  const porCobrar = datos.semanas.filter((s) => ['esperando', 'tarde', 'parcial', 'curso'].includes(s.estado));
  const proximas = datos.semanas.filter((s) => s.estado === 'proxima').sort((a, b) => (a.semana < b.semana ? -1 : 1));
  const cobradas = datos.semanas.filter((s) => s.estado === 'cobrada' || s.estado === 'sin_deuda');
  const cobradasVisibles = verCobradas ? cobradas : cobradas.slice(0, 4);

  const deshacer = async (d: Deposito) => {
    if (!window.confirm(`¿Deshacer el depósito del ${corto(d.fecha)}? Sus partes vuelven a quedar por cobrar y la comisión sale de Contabilidad.`)) return;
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

  const tarjeta = (s: Semana) => {
    const abierta = !!abiertas[s.semana];
    const puedeMarcar = puedeDepositar && ['esperando', 'tarde', 'parcial'].includes(s.estado) && s.pendiente > 0.009;
    const cerrada = s.estado === 'cobrada' || s.estado === 'sin_deuda';
    const nota = s.estado === 'parcial' ? `por cobrar de ${usd(s.debia)}` : cerrada ? 'se debía' : 'por cobrar';
    const activas = s.partes.filter((t) => !t.cancelado).length;
    return (
      <Card key={s.semana} className={`overflow-hidden ${s.estado === 'proxima' ? 'border-dashed' : ''}`}>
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
              {s.pedidos_cantidad} pedido{s.pedidos_cantidad === 1 ? '' : 's'} con Cashea
              {s.segundas ? (s.segundas === activas ? ' · parte 2 de 2' : ` · ${s.segundas} en parte 2 de 2`) : ''}
              {s.cancelados ? ` · ${s.cancelados} cancelado${s.cancelados === 1 ? '' : 's'}` : ''}
            </p>
            <Etiqueta s={s} />
          </div>
          <div className="md:text-right">
            <p className="font-bell-mt text-[22px] leading-tight" style={s.estado === 'proxima' ? { color: MORADO } : undefined}>{usd(cerrada ? s.debia : s.pendiente)}</p>
            <p className="text-xs text-muted-foreground">{nota}</p>
            {!cerrada && s.esperado > 0 && Math.abs(s.esperado - s.pendiente) > 0.009 && (
              <p className="text-xs text-muted-foreground">debería llegar ≈ {usd(s.esperado)}</p>
            )}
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
            {s.partes.map((p) => (
              <div key={p.clave} className="flex w-full justify-between gap-3 border-b border-[#f0e9de] px-4 py-2.5 text-left text-[13px] last:border-0">
                <span className="min-w-0">
                  <b className="font-semibold">N.º {p.pedido_id} · {p.cliente || 'Sin nombre'}</b>
                  {p.cancelado && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#fbeceb] px-2 py-px text-[11px] font-semibold text-[#b3261e]">Pedido cancelado</span>}
                  {!p.cancelado && p.cobrada && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#e8f3ec] px-2 py-px text-[11px] font-semibold text-[#2f7a4b]">Cobrada {corto(p.cobrada)}</span>}
                  {p.pedido_total ? (
                    <span className="mt-0.5 block">
                      Pedido <b className="font-semibold">{usd(p.pedido_total)}</b> · {!p.inicial.length ? 'sin inicial (promoción)' : <>inicial <b className="font-semibold">{((p.inicial_usd || 0) / p.pedido_total * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })}&nbsp;%</b> ({usd(p.inicial_usd || 0)})</>}
                    </span>
                  ) : null}
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    venta {corto(p.dia)}{p.cuotas ? ` · ${p.cuotas} cuotas` : ''}{p.de > 1 ? ` · ${textoParte(p)}` : ''}{p.orden ? ` · orden ${p.orden}` : ''}
                    {p.inicial.length ? ` · inicial ${p.inicial.map((i) => (i.moneda === 'Bs' ? `Bs ${nf(i.monto)}` : `${i.moneda} ${nf(i.monto)}`)).join(' + ')}` : ''}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <b className={`tabular-nums ${p.cancelado ? 'text-muted-foreground line-through' : ''}`}>{usd(p.monto)}</b>
                  <small className="-mt-1 text-[11px] text-muted-foreground">{p.de > 1 ? textoParte(p) : 'financió Cashea'}</small>
                  {p.pedido_id ? <IrAlPedido onClick={() => navigate(`/pedidos?pedido=${p.pedido_id}`)} /> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    );
  };

  const titulo = (t: string, nota?: string) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 pt-1">
      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#9a7b4f]">{t}</h3>
      {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Cifra titulo="Ya debió llegar" valor={usd(r.vencido)} color={r.vencido > 0.009 ? '#3f2a80' : undefined}
          nota={r.semanas_sin_depositar ? `${r.semanas_sin_depositar} semana${r.semanas_sin_depositar === 1 ? '' : 's'} sin depositar` : 'nada atrasado'} />
        <Cifra titulo="Por llegar más adelante" valor={usd(r.por_llegar)} color={MORADO}
          nota={r.proxima_llegada ? `la próxima el ${conDiaMes(r.proxima_llegada)}` : 'nada pendiente'} />
        <Cifra titulo="Depositó este mes" valor={usd(r.depositado_mes)} nota="lo que llegó a los bancos" />
        <Cifra titulo="Comisión de Cashea este mes" valor={usd(r.comision_mes)}
          nota={`${r.comision_mes_pct != null ? `${nf(r.comision_mes_pct, 1)} % de lo cobrado · ` : ''}va a Contabilidad`} />
      </div>

      {datos.semanas.length === 0 && (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Todavía no hay pagos con Cashea. Se registran en el pedido: Registrar pago → Cashea.</CardContent></Card>
      )}

      {porCobrar.length > 0 && titulo('Por cobrar')}
      {porCobrar.map(tarjeta)}

      {proximas.length > 0 && titulo('Próximas', '2.ª mitad de las ventas en 6 cuotas: llega 42 días después')}
      {proximas.map(tarjeta)}

      {cobradas.length > 0 && titulo('Cobradas')}
      {cobradasVisibles.map(tarjeta)}
      {cobradas.length > 4 && (
        <Button variant="outline" className="h-11 w-full" onClick={() => setVerCobradas((v) => !v)}>
          {verCobradas ? 'Ver menos semanas cobradas' : `Ver las ${cobradas.length} semanas cobradas`}
        </Button>
      )}

      <p className="text-xs text-muted-foreground">
        Cada parte se cobra en la semana que le toca (lunes a domingo): 3 cuotas, todo en la semana de la venta; 6 cuotas, la mitad esa
        semana y la otra mitad 42 días después. "Debería llegar ≈" descuenta {datos.tarifas?.servicio_pct ?? 5} % de servicio sobre la venta
        y {datos.tarifas?.adelanto_pct ?? 4} % de adelanto sobre lo financiado; es solo referencia.
        {puedeDepositar ? ' En "Llegó el depósito" la comisión es lo que tocaba menos lo que llegó, y se anota sola en Contabilidad.' : ' Marcar los depósitos lo hace quien tiene Contabilidad.'}
      </p>

      {semanaDep && <VentanaDeposito semana={semanaDep} todas={datos.semanas} onCerrar={() => setSemanaDep(null)} onListo={() => { setSemanaDep(null); onCambio(); }} />}
    </>
  );
}

function VentanaDeposito({ semana, todas, onCerrar, onListo }: { semana: Semana; todas: Semana[]; onCerrar: () => void; onListo: () => void }) {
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
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verOtras, setVerOtras] = useState(false);

  // Partes que faltan: las de esta semana van marcadas; las de otras semanas se suman si vinieron en este depósito
  const libres = (s: Semana) => s.partes.filter((t) => !t.cancelado && !t.cobrada);
  const deEsta = libres(semana);
  const otras = todas.filter((s) => s.semana !== semana.semana).flatMap(libres).sort((a, b) => (a.semana < b.semana ? -1 : 1));
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(deEsta.map((t) => t.clave)));
  const elegidas = [...deEsta, ...otras].filter((t) => marcadas.has(t.clave));
  const tocaba = r2(elegidas.reduce((a, t) => a + t.monto, 0));
  const esperado = r2(elegidas.reduce((a, t) => a + t.esperado, 0));
  const alternar = (k: string) => setMarcadas((m) => { const n = new Set(m); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const montoN = leerNumero(monto);
  const tasaN = leerNumero(tasa);
  const llegoUsd = r2(enBs ? (tasaN > 0 ? montoN / tasaN : 0) : montoN);
  const comision = r2(Math.max(0, tocaba - llegoUsd));
  const pasa = llegoUsd > tocaba + 0.05;
  const listo = montoN > 0 && (!enBs || tasaN > 0);

  const guardar = async () => {
    setError(null);
    if (!bancoId) return setError('Elige el banco donde llegó.');
    if (!elegidas.length) return setError('Marca qué vino en este depósito.');
    if (!(montoN > 0)) return setError('Escribe cuánto llegó.');
    if (enBs && !(tasaN > 0)) return setError('Escribe la tasa que usó Cashea.');
    if (pasa) return setError('Llegó más de lo que tocaba: marca también las partes que vinieron en este depósito.');
    setGuardando(true);
    try {
      await registrarDepositoCashea({ semana: semana.semana, fecha, banco_id: bancoId, monto: r2(montoN), tasa: enBs ? tasaN : null, referencia: referencia.trim(), partes: elegidas.map((t) => t.clave) });
      toast.success(comision > 0 ? `Depósito anotado. Comisión de ${usd(comision)} anotada en Contabilidad.` : 'Depósito anotado.');
      onListo();
    } catch (e: any) {
      setError(e?.message || 'No se pudo guardar el depósito');
    } finally {
      setGuardando(false);
    }
  };

  const fila = (t: Parte, otraSemana: boolean) => (
    <label key={t.clave} className="flex cursor-pointer items-start gap-2.5 border-b border-[#f0e9de] px-3 py-2 text-[13px] last:border-0">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#5b3fa0]" checked={marcadas.has(t.clave)} onChange={() => alternar(t.clave)} />
      <span className="min-w-0 flex-1">
        <b className="font-semibold">N.º {t.pedido_id} · {t.cliente || 'Sin nombre'}</b>
        <span className="block text-xs text-muted-foreground">
          {t.cuotas ? `${t.cuotas} cuotas` : 'Cashea'}{t.de > 1 ? ` · ${textoParte(t)}` : ''}{otraSemana ? ` · semana del ${corto(t.semana)}` : ''}
        </span>
      </span>
      <b className="shrink-0 tabular-nums">{usd(t.monto)}</b>
    </label>
  );

  const campo = 'mt-1 h-11 w-full rounded-[11px] border border-input bg-card px-3 text-base outline-none focus:border-foreground md:text-sm';
  const etiqueta = 'block text-[12.5px] font-semibold text-foreground';
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-24px)] max-w-[540px] overflow-y-auto rounded-2xl bg-[#f7f2ea] p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="font-bell-mt text-[23px] font-normal">Llegó el depósito de Cashea</DialogTitle>
          <DialogDescription className="text-[13px]">
            Semana {semana.texto} · toca <b className="text-foreground">{usd(semana.pendiente)}</b>
            {semana.esperado > 0 ? ` · debería llegar ≈ ${usd(semana.esperado)}` : ''}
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
          <div className="min-[421px]:col-span-2">
            <label className={etiqueta}>Referencia <span className="font-medium text-muted-foreground">(opcional)</span></label>
            <input className={campo} value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Nº del depósito" />
          </div>
        </div>

        <div>
          <p className={etiqueta}>Qué vino en este depósito</p>
          <div className="mt-1 overflow-hidden rounded-[12px] border border-border bg-card">
            {deEsta.length ? deEsta.map((t) => fila(t, false)) : <p className="px-3 py-2 text-[13px] text-muted-foreground">No quedan partes de esta semana.</p>}
            {verOtras && otras.map((t) => fila(t, true))}
          </div>
          {otras.length > 0 && (
            <button type="button" onClick={() => setVerOtras((v) => !v)} className="mt-1.5 text-[12.5px] font-semibold underline-offset-2 hover:underline" style={{ color: MORADO }}>
              {verOtras ? 'Ocultar partes de otras semanas' : `Agregar partes de otras semanas (${otras.length})`}
            </button>
          )}
        </div>

        <div className="rounded-[14px] border border-border bg-card px-3.5 py-1 text-[13.5px]">
          <div className="flex justify-between border-b border-[#f0e9de] py-2"><span>Tocaba</span><b>{usd(tocaba)}</b></div>
          <div className="flex justify-between border-b border-[#f0e9de] py-2 text-muted-foreground"><span>Debería llegar ≈</span><span>{usd(esperado)}</span></div>
          <div className="flex justify-between border-b border-[#f0e9de] py-2"><span>Llegó</span><b>{usd(llegoUsd)}</b></div>
          <div className="flex justify-between py-2">
            <span>Comisión de Cashea</span>
            <b className="text-[#b3261e]">{listo && !pasa ? `${usd(comision)}${tocaba > 0 && comision > 0 ? ` · ${nf((comision / tocaba) * 100, 1)} %` : ''}` : '—'}</b>
          </div>
        </div>
        {pasa && <p className="text-[12px] font-medium text-[#b3261e]">Llegó más de lo que tocaba. Marca también las partes que vinieron en este depósito.</p>}
        <p className="text-[11.5px] text-muted-foreground">
          La comisión es lo que tocaba menos lo que llegó. Al guardar, el dinero se ve en {banco?.nombre || 'el banco'} y la comisión se anota sola como gasto
          "Comisión de Cashea" en Contabilidad. Lo que no marques sigue por cobrar.
        </p>
        <div className="flex gap-2.5">
          <Button variant="outline" className="h-11 flex-1" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button className="h-11 flex-1 bg-foreground text-white hover:bg-black" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** En la ventana del pedido: "Cashea · 6 cuotas · parte 1 cobrada · parte 2 llega ≈ 27 ene". */
export function CasheaDelPedido({ pedidoId }: { pedidoId: number }) {
  const q = useQuery<any[]>({ queryKey: ['cashea-pedido', pedidoId], queryFn: () => getCasheaDePedido(pedidoId), staleTime: 30_000 });
  const partes = Array.isArray(q.data) ? q.data : [];
  if (!partes.length) return null;
  const cuotas = partes[0]?.cuotas;
  const texto = partes.map((t: any) => {
    const nombre = t.de > 1 ? `parte ${t.parte} ` : '';
    if (t.estado === 'cancelado') return `${nombre}pedido cancelado`;
    if (t.estado === 'cobrada') return `${nombre}cobrada${t.cobrada ? ` ${corto(t.cobrada)}` : ''}`;
    if (t.estado === 'atrasada') return `${nombre}debió llegar ${corto(t.llega_hasta)}`;
    return `${nombre}llega ≈ ${corto(t.llega_hasta)}`;
  }).join(' · ');
  return (
    <span className="inline-block rounded-[14px] border border-[#ddd2f3] bg-[#f1ecfb] px-2.5 py-1 text-[#5b3fa0]">
      <b className="font-semibold">Cashea</b>{cuotas ? ` · ${cuotas} cuotas` : ''} · {texto}
    </span>
  );
}
