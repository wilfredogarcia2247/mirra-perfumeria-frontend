import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Search, X } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getPagosLista, getCasheaPorCobrar } from '@/integrations/api';
import CasheaCobro, { DatosCashea, MORADO, IrAlPedido } from '@/components/CasheaCobro';
import { usePuedeVerCostos } from '@/hooks/use-ver-costos';

// Finanzas → Pagos (2026-12-12, maqueta maquetas/estilo-nuevo/panel-pagos.html aprobada por el dueño):
// cada pago registrado en los pedidos, por banco y período. Solo muestra; tocar un pago abre su pedido.
// "Registró" se guarda desde esta versión (pagos.usuario); los pagos de antes salen "sin dato".
// Cashea (2026-12-12): la parte que financia Cashea no va en los bancos sino en la tarjeta "Por cobrar a Cashea";
// el depósito aparece en su banco solo cuando se marca "Llegó el depósito".

interface Pago {
  id: number; fecha: string; pedido_id: number | null; cliente: string | null; pedido_estado: string | null;
  banco_id: number | null; banco: string; moneda: string; forma: string; referencia: string;
  monto: number; tasa: number | null; usd: number | null; registro: string | null;
  cashea?: 'inicial' | 'financiado' | null; cashea_cuotas?: number | null; tipo?: string; deposito_id?: number;
}

type Periodo = 'hoy' | 'ayer' | 'semana' | 'mes' | 'pasado' | 'fechas';
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'ayer', label: 'Ayer' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'mes', label: 'Este mes' },
  { id: 'pasado', label: 'Mes pasado' },
  { id: 'fechas', label: 'Elegir fechas…' },
];
const POR_PAGINA = 40;
// Un color por banco (en el orden en que aparecen); suaves para no cargar la pantalla
const COLORES = ['#1f4e8c', '#2f6f62', '#6b3fa0', '#b8860b', '#5a6b3a', '#8c3b3b', '#3d6b8c', '#7a6a58'];
const MONEDAS = ['Bs', '$', 'USDT'];

const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function fechasDe(p: Periodo, desdeElegido: string, hastaElegido: string): [string, string] {
  const hoy = new Date();
  const y = hoy.getFullYear(), m = hoy.getMonth(), d = hoy.getDate();
  if (p === 'hoy') return [dia(hoy), dia(hoy)];
  if (p === 'ayer') { const a = new Date(y, m, d - 1); return [dia(a), dia(a)]; }
  if (p === 'semana') { const l = new Date(y, m, d - ((hoy.getDay() + 6) % 7)); return [dia(l), dia(hoy)]; }
  if (p === 'pasado') return [dia(new Date(y, m - 1, 1)), dia(new Date(y, m, 0))];
  if (p === 'fechas' && desdeElegido && hastaElegido) return desdeElegido <= hastaElegido ? [desdeElegido, hastaElegido] : [hastaElegido, desdeElegido];
  return [dia(new Date(y, m, 1)), dia(hoy)];
}
const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const nf = (n: number, dec = 2) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const dinero = (moneda: string, n: number) => (moneda === 'Bs' ? `Bs ${nf(n)}` : moneda === 'USDT' ? `${nf(n)} USDT` : moneda === '$' ? `$ ${nf(n)}` : `${nf(n)} ${moneda}`);
// La fecha llega en hora de Venezuela como texto "2026-12-12T14:05:00": se lee tal cual, sin cambiar de zona
function hora(f: string) {
  const [h, mi] = f.slice(11, 16).split(':').map(Number);
  return `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function nombreDia(f: string) {
  const k = f.slice(0, 10);
  const hoy = new Date();
  if (k === dia(hoy)) return 'Hoy';
  if (k === dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1))) return 'Ayer';
  const [y, m, d] = k.split('-').map(Number);
  const fecha = new Date(y, m - 1, d);
  return `${DIAS[fecha.getDay()]} ${d} ${MESES[m - 1]}${y !== hoy.getFullYear() ? ` ${y}` : ''}`;
}
function totalesPorMoneda(lista: Pago[]) {
  const t = new Map<string, number>();
  for (const p of lista) t.set(p.moneda, (t.get(p.moneda) || 0) + p.monto);
  return [...t.entries()].sort((a, b) => (MONEDAS.indexOf(a[0]) + 1 || 9) - (MONEDAS.indexOf(b[0]) + 1 || 9)).map(([m, n]) => dinero(m, n));
}

function Quien({ nombre, chico }: { nombre: string | null; chico?: boolean }) {
  if (!nombre) return <span className="italic text-[#b2a797]">sin dato</span>;
  const corto = nombre.replace(/@.*/, '');
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`grid shrink-0 place-items-center rounded-full bg-[#2b2622] font-semibold text-[#f3e7d0] ${chico ? 'h-5 w-5 text-[9px]' : 'h-6 w-6 text-[10px]'}`}>{corto.slice(0, 1).toUpperCase()}</span>
      {corto}
    </span>
  );
}
const TagCashea = ({ p }: { p: Pago }) => (p.cashea === 'inicial' || p.tipo === 'deposito_cashea'
  ? <span className="ml-1.5 whitespace-nowrap rounded-full border border-[#ddd2f3] bg-[#f1ecfb] px-2 py-px text-[11px] font-bold text-[#5b3fa0]">{p.tipo === 'deposito_cashea' ? 'Cashea · no es venta' : `Cashea · inicial${p.cashea_cuotas ? ` · ${p.cashea_cuotas} cuotas` : ''}`}</span> : null);
const Cancelado = ({ p }: { p: Pago }) => (String(p.pedido_estado || '').toLowerCase() === 'cancelado'
  ? <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#fbeceb] px-2 py-px text-[11px] font-semibold text-[#b3261e]">Pedido cancelado</span> : null);

export default function Pagos() {
  const navigate = useNavigate();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [desdeElegido, setDesdeElegido] = useState('');
  const [hastaElegido, setHastaElegido] = useState('');
  const [banco, setBanco] = useState<number | null>(null); // null = todos
  const [forma, setForma] = useState('');
  const [texto, setTexto] = useState('');
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const [verCashea, setVerCashea] = useState(false);
  const puedeDepositar = usePuedeVerCostos(); // Admin o Contabilidad
  const [desde, hasta] = fechasDe(periodo, desdeElegido, hastaElegido);

  const consulta = useQuery<Pago[]>({
    queryKey: ['pagos-lista', desde, hasta],
    queryFn: () => getPagosLista(desde, hasta),
    staleTime: 30_000,
  });
  // Lo que financia Cashea no entró a ningún banco: va en "Por cobrar a Cashea"
  const delPeriodo = useMemo(() => (consulta.data || []).filter((p) => p.cashea !== 'financiado'), [consulta.data]);
  const cashea = useQuery<DatosCashea>({ queryKey: ['cashea-por-cobrar'], queryFn: getCasheaPorCobrar, staleTime: 30_000 });
  const hayCashea = !!cashea.data && cashea.data.semanas.length > 0;
  const refrescarCashea = () => { cashea.refetch(); consulta.refetch(); };

  // Búsqueda: referencia, cliente o número de pedido
  const buscados = useMemo(() => {
    const t = normal(texto.trim()).replace(/^n\.?º?\s*/, '');
    if (!t) return delPeriodo;
    return delPeriodo.filter((p) => normal(p.referencia).includes(t) || normal(p.cliente || '').includes(t) || String(p.pedido_id || '').includes(t));
  }, [delPeriodo, texto]);

  // Bancos del período (con su color), los que más pagos tienen primero
  const bancos = useMemo(() => {
    const m = new Map<number, { id: number; nombre: string; moneda: string; pagos: Pago[] }>();
    for (const p of buscados) {
      const id = p.banco_id ?? 0;
      if (!m.has(id)) m.set(id, { id, nombre: p.banco, moneda: p.moneda, pagos: [] });
      m.get(id)!.pagos.push(p);
    }
    return [...m.values()].sort((a, b) => b.pagos.length - a.pagos.length || a.nombre.localeCompare(b.nombre))
      .map((b, i) => ({ ...b, color: COLORES[i % COLORES.length], total: b.pagos.reduce((s, p) => s + p.monto, 0) }));
  }, [buscados]);
  const colorDe = (id: number | null) => bancos.find((b) => b.id === (id ?? 0))?.color || '#7a6a58';
  const elegido = banco == null ? null : bancos.find((b) => b.id === banco) || null;
  const delBanco = elegido ? elegido.pagos : banco == null ? buscados : [];

  const formas = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of delBanco) c.set(p.forma, (c.get(p.forma) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [delBanco]);
  const lista = forma ? delBanco.filter((p) => p.forma === forma) : delBanco;
  const visibles = lista.slice(0, mostrar);

  // Cifras
  const usd = lista.reduce((s, p) => s + (p.usd || 0), 0);
  const sinUsd = lista.some((p) => p.usd == null);
  const pedidos = new Set(lista.filter((p) => p.pedido_id).map((p) => p.pedido_id)).size;
  const dias = new Set(lista.map((p) => p.fecha.slice(0, 10))).size || 1;
  const masUsada = [...formas].sort((a, b) => b[1] - a[1])[0];

  const cambiarBanco = (id: number | null) => { setBanco(id); setForma(''); setMostrar(POR_PAGINA); setVerCashea(false); };
  const abrirPedido = (p: Pago) => { if (p.pedido_id) navigate(`/pedidos?pedido=${p.pedido_id}`); };

  // Grupos por día (con el total del día de toda la lista filtrada, no solo lo visible)
  const grupos: { dia: string; pagos: Pago[]; total: string[]; n: number }[] = [];
  visibles.forEach((p) => {
    const k = p.fecha.slice(0, 10);
    const g = grupos[grupos.length - 1];
    if (g && g.dia === k) g.pagos.push(p);
    else {
      const delDia = lista.filter((x) => x.fecha.slice(0, 10) === k);
      grupos.push({ dia: k, pagos: [p], total: totalesPorMoneda(delDia), n: delDia.length });
    }
  });

  const descargar = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Pagos');
    const per = periodo === 'fechas' ? `${desde} al ${hasta}` : PERIODOS.find((p) => p.id === periodo)?.label;
    ws.addRow([`Pagos recibidos · ${elegido ? elegido.nombre : 'Todos los bancos'} · ${per}${forma ? ` · ${forma}` : ''}`]).font = { bold: true };
    ws.addRow([`${lista.length} pagos · ${totalesPorMoneda(lista).join(' · ')}`]);
    ws.addRow([]);
    ws.addRow(['Fecha', 'Hora', 'Pedido', 'Cliente', 'Estado del pedido', 'Banco', 'Forma de pago', 'Referencia', 'Moneda', 'Monto', 'Tasa', '≈ $', 'Registró']).font = { bold: true };
    for (const p of lista) {
      ws.addRow([p.fecha.slice(0, 10), hora(p.fecha), p.pedido_id || '', p.cliente || '', p.pedido_estado || '', p.banco, p.forma, p.referencia, p.moneda,
        p.monto, p.tasa ?? '', p.usd ?? '', p.registro || 'sin dato']);
    }
    [12, 10, 9, 26, 14, 18, 18, 18, 9, 14, 10, 12, 22].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `pagos-${desde}-al-${hasta}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const montoCon = (p: Pago, conDetalle: boolean) => (
    <span className="whitespace-nowrap font-semibold tabular-nums">
      {dinero(p.moneda, p.monto)}
      {conDetalle && p.moneda === 'Bs' && p.usd != null && (
        <span className="block text-[11.5px] font-medium text-muted-foreground">≈ $ {nf(p.usd)}{p.tasa ? ` · tasa ${nf(p.tasa)}` : ''}</span>
      )}
    </span>
  );

  return (
    <Layout>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[#a8874a]">Finanzas · Pagos</p>
            <h2 className="mt-1 font-bell-mt text-[28px] font-normal leading-tight md:text-[32px]">Pagos recibidos</h2>
            <p className="text-sm text-muted-foreground">Cada pago registrado en los pedidos, por banco.</p>
          </div>
          <Button variant="outline" className="h-9" onClick={descargar} disabled={!lista.length}><Download className="h-4 w-4" />Descargar Excel</Button>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-[1_1_300px] lg:max-w-[440px]">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
            <input
              value={texto}
              onChange={(e) => { setTexto(e.target.value); setMostrar(POR_PAGINA); }}
              placeholder="Referencia, cliente o N.º de pedido"
              aria-label="Buscar pago"
              className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-9 text-base outline-none focus:border-foreground/40 md:text-[13.5px]"
            />
            {texto && (
              <button type="button" onClick={() => setTexto('')} aria-label="Borrar búsqueda" className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <select
            value={periodo}
            onChange={(e) => { setPeriodo(e.target.value as Periodo); setMostrar(POR_PAGINA); }}
            aria-label="Período"
            className="h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base md:flex-none md:text-[13px]"
          >
            {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {periodo === 'fechas' && (
            <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 md:w-auto">
              <input type="date" value={desdeElegido} onChange={(e) => setDesdeElegido(e.target.value)} aria-label="Desde" className="h-11 w-full min-w-0 rounded-xl border border-border bg-card px-2.5 text-base md:text-[13px]" />
              <span className="text-sm text-muted-foreground">al</span>
              <input type="date" value={hastaElegido} onChange={(e) => setHastaElegido(e.target.value)} aria-label="Hasta" className="h-11 w-full min-w-0 rounded-xl border border-border bg-card px-2.5 text-base md:text-[13px]" />
            </div>
          )}
        </div>

        {consulta.isLoading && <Card><CardContent className="p-6 text-sm text-muted-foreground">Cargando pagos...</CardContent></Card>}
        {consulta.isError && <Card><CardContent className="p-6 text-sm text-muted-foreground">No se pudieron cargar los pagos.</CardContent></Card>}

        {consulta.data && (
          <>
            {/* Bancos: una tarjeta por cuenta; se deslizan de lado en el teléfono */}
            <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:px-0 xl:grid-cols-6 [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => cambiarBanco(null)}
                className={`w-[150px] shrink-0 rounded-[14px] border bg-card p-3 text-left md:w-auto ${banco == null && !verCashea ? 'border-[#2b2622] shadow-[inset_0_0_0_1px_#2b2622]' : 'border-border'}`}
              >
                <span className="text-[12.5px] font-semibold">Todos los bancos</span>
                <span className="mt-1.5 block text-[14px] font-semibold leading-snug">
                  {totalesPorMoneda(buscados).map((t) => <span key={t} className="block whitespace-nowrap">{t}</span>)}
                  {!buscados.length && '—'}
                </span>
                <span className="text-[11.5px] text-muted-foreground">{buscados.length} pago{buscados.length === 1 ? '' : 's'}</span>
              </button>
              {bancos.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => cambiarBanco(b.id)}
                  className={`w-[150px] shrink-0 rounded-[14px] border bg-card p-3 text-left md:w-auto ${banco === b.id && !verCashea ? 'border-[#2b2622] shadow-[inset_0_0_0_1px_#2b2622]' : 'border-border'}`}
                >
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: b.color }} /><span className="truncate">{b.nombre}</span></span>
                  <span className="mt-1.5 block whitespace-nowrap font-bell-mt text-[20px] leading-tight">
                    <small className="mr-1 font-sans text-[11px] text-muted-foreground">{b.moneda}</small>{nf(b.total)}
                  </span>
                  <span className="text-[11.5px] text-muted-foreground">{b.pagos.length} pago{b.pagos.length === 1 ? '' : 's'}</span>
                </button>
              ))}
              {hayCashea && cashea.data && (
                <button
                  type="button"
                  onClick={() => { setVerCashea(true); setBanco(null); setForma(''); }}
                  className={`w-[160px] shrink-0 rounded-[14px] border p-3 text-left md:w-auto ${verCashea ? 'border-[#5b3fa0] bg-[#faf8fe] shadow-[inset_0_0_0_1px_#5b3fa0]' : 'border-dashed border-[#cfc2ee] bg-[#faf8fe]'}`}
                >
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold"><span className="h-2 w-2 shrink-0 rounded-full bg-[#7b5cd6]" /><span className="truncate">Por cobrar a Cashea</span></span>
                  <span className="mt-1.5 block whitespace-nowrap font-bell-mt text-[20px] leading-tight">
                    <small className="mr-1 font-sans text-[11px] text-muted-foreground">$</small>{nf(cashea.data.resumen.debe)}
                  </span>
                  <span className="text-[11.5px] text-muted-foreground">
                    {cashea.data.resumen.semanas_sin_depositar
                      ? <><b style={{ color: MORADO }}>{cashea.data.resumen.semanas_sin_depositar} semana{cashea.data.resumen.semanas_sin_depositar === 1 ? '' : 's'}</b> sin depositar</>
                      : 'Al día'}
                  </span>
                </button>
              )}
            </div>

            {verCashea && cashea.data && <CasheaCobro datos={cashea.data} puedeDepositar={puedeDepositar} onCambio={refrescarCashea} />}

            {!verCashea && (<>

            {/* Cifras (en el teléfono solo las dos primeras) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <Card><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">{elegido ? `Cobrado en ${elegido.nombre}` : 'Cobrado en total'}</p>
                <p className="mt-0.5 whitespace-nowrap font-bell-mt text-[22px] leading-tight md:text-[27px]">
                  {elegido
                    ? <><small className="mr-1 font-sans text-[12.5px] text-muted-foreground">{elegido.moneda}</small>{nf(lista.reduce((s, p) => s + p.monto, 0))}</>
                    : <><small className="mr-1 font-sans text-[12.5px] text-muted-foreground">≈ $</small>{nf(usd)}</>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {elegido && elegido.moneda === 'Bs' ? `≈ $ ${nf(usd)} con la tasa de cada pago` : elegido ? 'en la moneda de la cuenta' : 'Sumando todas las cuentas con la tasa de cada pago'}
                  {sinUsd && ' (algunos sin tasa)'}
                </p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Pagos</p>
                <p className="mt-0.5 font-bell-mt text-[22px] leading-tight md:text-[27px]">{lista.length}</p>
                <p className="text-xs text-muted-foreground">de {pedidos} pedido{pedidos === 1 ? '' : 's'}</p>
              </CardContent></Card>
              <Card className="hidden md:block"><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Por día</p>
                <p className="mt-0.5 font-bell-mt text-[27px] leading-tight">{nf(lista.length / dias, 1)}</p>
                <p className="text-xs text-muted-foreground">pagos en promedio</p>
              </CardContent></Card>
              <Card className="hidden md:block"><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Forma más usada</p>
                <p className="mt-0.5 truncate font-bell-mt text-[20px] leading-tight">{masUsada ? masUsada[0] : '—'}</p>
                <p className="text-xs text-muted-foreground">{masUsada ? `${masUsada[1]} de ${delBanco.length} pagos` : ''}</p>
              </CardContent></Card>
            </div>

            {/* Formas de pago del banco elegido */}
            {formas.length > 0 && (
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
                {[['', 'Todas', delBanco.length] as const, ...formas.map(([f, n]) => [f, f, n] as const)].map(([v, t, n]) => (
                  <button
                    key={v || 'todas'}
                    type="button"
                    onClick={() => { setForma(v); setMostrar(POR_PAGINA); }}
                    className={`h-[34px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] ${forma === v ? 'border-[#2b2622] bg-[#2b2622] text-[#f3e7d0]' : 'border-border bg-card'}`}
                  >
                    {t} <span className={forma === v ? 'text-[#cbb994]' : 'text-muted-foreground'}>{n}</span>
                  </button>
                ))}
              </div>
            )}

            {lista.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No hay pagos con estos filtros.</CardContent></Card>
            ) : (
              <>
                {/* Tabla: PC y tablet acostada */}
                <Card className="hidden overflow-hidden lg:block">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-border bg-[#fbf7f0] text-left text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                        <th className="px-3.5 py-2.5 font-semibold">Hora</th>
                        <th className="px-3.5 py-2.5 font-semibold">Pedido</th>
                        <th className="px-3.5 py-2.5 font-semibold">Forma de pago</th>
                        <th className="px-3.5 py-2.5 font-semibold">Banco</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">Monto</th>
                        <th className="px-3.5 py-2.5 font-semibold">Registró</th>
                        <th className="px-3.5 py-2.5"><span className="sr-only">Pedido</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {grupos.map((g) => [
                        <tr key={`d-${g.dia}`} className="border-b border-border bg-[#f6f0e6] text-xs text-muted-foreground">
                          <td colSpan={7} className="px-3.5 py-2">
                            <span className="font-semibold text-foreground">{nombreDia(g.dia)}</span> · {g.n} pago{g.n === 1 ? '' : 's'}
                            <span className="float-right font-semibold text-foreground">{g.total.join(' · ')}</span>
                          </td>
                        </tr>,
                        ...g.pagos.map((p) => (
                          <tr key={p.id} className="border-b border-[#f0e9de] last:border-0 hover:bg-[#fbf7f0]">
                            <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums text-muted-foreground">{hora(p.fecha)}</td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-semibold">{p.pedido_id ? `N.º ${p.pedido_id}` : p.tipo === 'deposito_cashea' ? 'Depósito de Cashea' : 'Sin pedido'}<Cancelado p={p} /><TagCashea p={p} /></p>
                              <p className="text-xs text-muted-foreground">{p.cliente || '—'}</p>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="whitespace-nowrap">{p.forma}</p>
                              {p.referencia && <p className="text-xs tabular-nums text-muted-foreground">Ref. {p.referencia}</p>}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5">
                              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: colorDe(p.banco_id) }} />{p.banco}</span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">{montoCon(p, true)}</td>
                            <td className="px-3.5 py-2.5"><Quien nombre={p.registro} /></td>
                            <td className="px-3.5 py-2.5 text-right">{p.pedido_id ? <IrAlPedido onClick={() => abrirPedido(p)} /> : null}</td>
                          </tr>
                        )),
                      ])}
                    </tbody>
                  </table>
                  <div className="flex justify-between gap-3 border-t border-border bg-[#fbf7f0] px-3.5 py-2.5 text-xs text-muted-foreground">
                    <span>Mostrando {visibles.length} de {lista.length} pagos</span>
                    <span>Puedes seleccionar y copiar el texto; "Ir al pedido" abre el pedido</span>
                  </div>
                </Card>

                {/* Tarjetas por día: teléfono y tablet de pie */}
                <div className="lg:hidden">
                  {grupos.map((g) => (
                    <div key={g.dia}>
                      <div className="mx-1 mb-2 mt-4 flex items-baseline justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a8874a]">{nombreDia(g.dia)}</p>
                        <p className="text-right text-xs text-muted-foreground">{g.total.join(' · ')}</p>
                      </div>
                      {g.pagos.map((p) => (
                        <div key={p.id} className="mb-2 flex w-full gap-2.5 rounded-2xl border border-border bg-card p-3 text-left">
                          <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] text-[11px] font-bold text-white" style={{ background: colorDe(p.banco_id) }}>
                            {p.banco.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="min-w-0 truncate text-[13.5px] font-semibold">{p.cliente || 'Sin cliente'}</span>
                              {montoCon(p, false)}
                            </span>
                            <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                              <span className="min-w-0 truncate">{p.pedido_id ? `N.º ${p.pedido_id}` : p.tipo === 'deposito_cashea' ? 'No es venta' : 'Sin pedido'}{p.cashea === 'inicial' ? ' · inicial Cashea' : ''} · {p.forma}{p.referencia ? ` · ${p.referencia}` : ''}</span>
                              <span className="shrink-0">{hora(p.fecha)}</span>
                            </span>
                            {(p.moneda === 'Bs' || p.registro || String(p.pedido_estado || '').toLowerCase() === 'cancelado') && (
                              <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                <span>{p.moneda === 'Bs' && p.usd != null ? `≈ $ ${nf(p.usd)}` : ''}<Cancelado p={p} /></span>
                                {p.registro && <Quien nombre={p.registro} chico />}
                              </span>
                            )}
                            {p.pedido_id ? <span className="mt-1.5 flex justify-end"><IrAlPedido onClick={() => abrirPedido(p)} /></span> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                  <p className="px-1 text-xs text-muted-foreground">Mostrando {visibles.length} de {lista.length}</p>
                </div>

                {mostrar < lista.length && (
                  <Button variant="outline" className="h-11 w-full" onClick={() => setMostrar((n) => n + POR_PAGINA)}>
                    Ver {Math.min(POR_PAGINA, lista.length - mostrar)} más
                  </Button>
                )}
              </>
            )}

            </>)}

            {!verCashea && <p className="text-xs text-muted-foreground">
              Cada banco suma en su propia moneda; "≈ $" es lo que equivale con la tasa guardada en cada pago (o la del pedido si falta).
              La hora es la de cuando se registró el pago. "Registró" se guarda desde esta versión: los pagos de antes salen como "sin dato".
              {hayCashea ? ' Lo que financia Cashea está en "Por cobrar a Cashea"; su depósito aparece en el banco al marcarlo.' : ''}
            </p>}
          </>
        )}
      </div>
    </Layout>
  );
}
