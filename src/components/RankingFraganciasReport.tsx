import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getRankingFragancias } from '@/integrations/api';

// Ranking de fragancias (reemplaza "Productos favoritos", que solo mostraba 10).
// Todas las fragancias del catálogo: puesto por frascos vendidos (cualquier tamaño; empate: más pedidos)
// o por esencia gastada (frascos × gramos de esencia de la receta actual de cada tamaño).
// Ventas: pedidos completados con pago, sin regalías (mismo criterio que "Cómo vamos").

interface Tamano { ml: string; frascos: number; gramos: number }
interface Fragancia {
  id: number; nombre: string; nombre_mirra: string | null; visible: boolean;
  frascos: number; gramos: number; pedidos: number; sin_receta: number; por_tamano: Tamano[];
}
interface Fila extends Fragancia { pFrascos: number; pEsencia: number }

type Periodo = 'todo' | 'mes' | 'pasado' | '3m';
type Orden = 'frascos' | 'esencia';

const PERIODOS: { id: Periodo; label: string; corto: string }[] = [
  { id: 'todo', label: 'Desde siempre', corto: 'Desde siempre' },
  { id: 'mes', label: 'Este mes', corto: 'Este mes' },
  { id: 'pasado', label: 'Mes pasado', corto: 'Mes pasado' },
  { id: '3m', label: 'Últimos 3 meses', corto: 'Últimos 3 meses' },
];
const POR_PAGINA = 20;

const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function fechasDe(p: Periodo): [string, string] {
  const hoy = new Date();
  const y = hoy.getFullYear(), m = hoy.getMonth();
  if (p === 'mes') return [dia(new Date(y, m, 1)), dia(new Date(y, m + 1, 0))];
  if (p === 'pasado') return [dia(new Date(y, m - 1, 1)), dia(new Date(y, m, 0))];
  if (p === '3m') return [dia(new Date(y, m - 2, 1)), dia(new Date(y, m + 1, 0))];
  return ['', ''];
}

const fmt = (n: number) => Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 1 });
const fmtG = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString('es-VE', { maximumFractionDigits: 1 })} kg` : `${fmt(Math.round(g))} g`);
const plural = (n: number, uno: string, varios: string) => `${fmt(n)} ${n === 1 ? uno : varios}`;
const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ordenMl = (ml: string) => (ml === 'otro' ? -1 : Number(ml));
const nombreMl = (ml: string) => (ml === 'otro' ? 'otro' : `${fmt(Number(ml))} ml`);

function Tamanos({ f, conGramos = false }: { f: Fragancia; conGramos?: boolean }) {
  const t = [...f.por_tamano].sort((a, b) => ordenMl(b.ml) - ordenMl(a.ml));
  if (t.length === 0) return <span className="rounded-full bg-muted px-2 py-0.5 text-[11.5px] text-muted-foreground">sin ventas</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {t.map((x) => (
        <span key={x.ml} className="rounded-full bg-[#f1eadf] px-2 py-0.5 text-[11.5px] text-muted-foreground">
          {nombreMl(x.ml)} <b className="font-semibold text-foreground">{fmt(x.frascos)}</b>{conGramos ? ` · ${fmtG(x.gramos)}` : ''}
        </span>
      ))}
    </div>
  );
}

export default function RankingFraganciasReport() {
  const [periodo, setPeriodo] = useState<Periodo>('todo');
  const [orden, setOrden] = useState<Orden>('frascos');
  const [datos, setDatos] = useState<Fragancia[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [texto, setTexto] = useState('');
  const [abierta, setAbierta] = useState(false);
  const [marcada, setMarcada] = useState<number | null>(null);
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const fichaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelado = false;
    setCargando(true);
    setError(false);
    const [ini, fin] = fechasDe(periodo);
    getRankingFragancias(ini || undefined, fin || undefined)
      .then((d) => { if (!cancelado) setDatos(Array.isArray(d?.fragancias) ? d.fragancias : []); })
      .catch(() => { if (!cancelado) { setDatos(null); setError(true); } })
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => { cancelado = true; };
  }, [periodo]);

  // Puestos en los dos órdenes (las que no vendieron van al final, por nombre)
  const lista = useMemo<Fila[]>(() => {
    if (!datos) return [];
    const porNombre = (a: Fragancia, b: Fragancia) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true });
    const porFrascos = [...datos].sort((a, b) => b.frascos - a.frascos || b.pedidos - a.pedidos || porNombre(a, b));
    const porEsencia = [...datos].sort((a, b) => b.gramos - a.gramos || b.frascos - a.frascos || porNombre(a, b));
    const pF = new Map(porFrascos.map((f, i) => [f.id, i + 1]));
    const pE = new Map(porEsencia.map((f, i) => [f.id, i + 1]));
    return (orden === 'frascos' ? porFrascos : porEsencia).map((f) => ({ ...f, pFrascos: pF.get(f.id)!, pEsencia: pE.get(f.id)! }));
  }, [datos, orden]);

  useEffect(() => { setMostrar(POR_PAGINA); }, [periodo, orden]);

  const total = lista.length;
  const conVentas = lista.filter((f) => f.frascos > 0).length;
  const totF = lista.reduce((s, f) => s + f.frascos, 0);
  const totG = lista.reduce((s, f) => s + f.gramos, 0);
  const sinReceta = lista.reduce((s, f) => s + f.sin_receta, 0);
  const maxF = Math.max(1, ...lista.map((f) => f.frascos));
  const maxG = Math.max(1, ...lista.map((f) => f.gramos));
  const puesto = (f: Fila) => (orden === 'frascos' ? f.pFrascos : f.pEsencia);
  const primera = lista[0];
  const b = marcada != null ? lista.find((f) => f.id === marcada) || null : null;

  const sugerencias = useMemo(() => {
    const t = normal(texto.trim());
    if (!t) return [];
    return lista.filter((f) => normal(`${f.nombre} ${f.nombre_mirra || ''}`).includes(t)).slice(0, 8);
  }, [texto, lista]);

  const elegir = (f: Fila) => {
    setMarcada(f.id);
    setTexto(f.nombre);
    setAbierta(false);
    setTimeout(() => fichaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };
  const limpiar = () => { setMarcada(null); setTexto(''); setAbierta(false); };

  // Filas visibles: las primeras N y, si la buscada está más abajo, ella con sus vecinas
  type Item = { salto: true } | { sinVentas: true } | Fila;
  const items: Item[] = [];
  const primeras = lista.slice(0, mostrar);
  let partes: Fila[][] = [primeras];
  if (b && puesto(b) > mostrar) {
    const i = puesto(b) - 1;
    partes = [primeras, lista.slice(Math.max(mostrar, i - 2), Math.min(total, i + 3))];
  }
  let yaSinVentas = false;
  partes.forEach((p, n) => {
    if (n > 0) items.push({ salto: true });
    for (const f of p) {
      if (f.frascos === 0 && !yaSinVentas) { yaSinVentas = true; items.push({ sinVentas: true }); }
      items.push(f);
    }
  });

  const descargar = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Ranking');
    const tamanos = Array.from(new Set(lista.flatMap((f) => f.por_tamano.map((t) => t.ml)))).sort((a, c) => ordenMl(c) - ordenMl(a));
    ws.addRow([`Ranking de fragancias · ${PERIODOS.find((p) => p.id === periodo)?.label} · ${orden === 'frascos' ? 'por frascos vendidos' : 'por esencia gastada'}`]).font = { bold: true };
    ws.addRow(['Solo pedidos completados con pago (sin regalías). Esencia gastada según la receta actual de cada tamaño.']);
    ws.addRow([]);
    const cab = ws.addRow(['Puesto', 'Fragancia', 'Nombre Mirra', 'Frascos', ...tamanos.map((t) => `Frascos ${nombreMl(t)}`), 'Esencia gastada (g)', 'Pedidos', 'Oculta en la tienda']);
    cab.font = { bold: true };
    for (const f of lista) {
      const porMl = new Map(f.por_tamano.map((t) => [t.ml, t.frascos]));
      ws.addRow([f.frascos > 0 ? puesto(f) : '', f.nombre, f.nombre_mirra || '', f.frascos, ...tamanos.map((t) => porMl.get(t) || 0), Math.round(f.gramos), f.pedidos, f.visible ? '' : 'Sí']);
    }
    ws.getColumn(2).width = 42;
    ws.getColumn(3).width = 24;
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ranking-fragancias-${periodo}-${dia(new Date())}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Filtros: buscador, periodo y orden en una fila */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-[1_1_300px] lg:max-w-[440px]">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
          <input
            value={texto}
            onChange={(e) => { setTexto(e.target.value); setAbierta(true); }}
            onFocus={() => setAbierta(true)}
            onBlur={() => setTimeout(() => setAbierta(false), 150)}
            placeholder="Buscar fragancia"
            aria-label="Buscar fragancia"
            className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-10 text-base outline-none focus:border-foreground/40 md:text-[13.5px]"
          />
          {texto && (
            <button type="button" onClick={limpiar} aria-label="Borrar" className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted">
              <X className="h-4 w-4" />
            </button>
          )}
          {abierta && texto.trim() && (
            <div className="absolute left-0 right-0 top-12 z-20 max-h-72 overflow-auto rounded-xl border border-border bg-card p-1.5 shadow-lg">
              {sugerencias.length === 0 && <p className="px-3 py-2.5 text-sm text-muted-foreground">No hay fragancias con ese nombre</p>}
              {sugerencias.map((f) => (
                <button key={f.id} type="button" onMouseDown={() => elegir(f)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-muted">
                  <span className="min-w-0 truncate">{f.nombre}{f.nombre_mirra ? <span className="text-muted-foreground"> · {f.nombre_mirra}</span> : null}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{f.frascos > 0 ? `puesto ${puesto(f)}` : 'sin ventas'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <select
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value as Periodo)}
          aria-label="Período"
          className="h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base md:flex-none md:text-[13px]"
        >
          {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <div role="group" aria-label="Ordenar por" className="flex h-11 flex-1 rounded-xl border border-border bg-[#f1eadf] p-[3px] md:flex-none">
          {(['frascos', 'esencia'] as Orden[]).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOrden(o)}
              className={`flex-1 whitespace-nowrap rounded-[9px] px-3 text-[13px] ${orden === o ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground'}`}
            >
              {o === 'frascos' ? 'Por frascos' : 'Por esencia gastada'}
            </button>
          ))}
        </div>
        <Button type="button" variant="outline" className="h-11" onClick={descargar} disabled={!datos || total === 0}>
          <Download className="h-4 w-4" /> Excel
        </Button>
      </div>

      {cargando && !datos && <Card><CardContent className="p-6 text-sm text-muted-foreground">Calculando el ranking...</CardContent></Card>}
      {error && <Card><CardContent className="p-6 text-sm text-muted-foreground">No se pudo cargar el ranking.</CardContent></Card>}

      {datos && (
        <div className={`space-y-4 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
          {/* Ficha de la fragancia buscada */}
          {b && (
            <div ref={fichaRef} className="rounded-2xl border border-[#dcc89f] bg-gradient-to-b from-[#fffdf8] to-[#fbf5ea] p-4 md:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a8874a]">{PERIODOS.find((p) => p.id === periodo)?.corto}</p>
                  <h3 className="mt-1 font-bell-mt text-[22px] font-normal leading-tight md:text-2xl">{b.nombre}</h3>
                  {(b.nombre_mirra || !b.visible) && (
                    <p className="text-xs text-muted-foreground">{b.nombre_mirra}{b.nombre_mirra && !b.visible ? ' · ' : ''}{!b.visible ? 'Oculto en la tienda' : ''}</p>
                  )}
                  <p className="mt-1.5 text-sm">
                    {b.frascos > 0
                      ? <>es la fragancia <b className="font-bell-mt text-xl font-normal">{puesto(b)}</b> de <b className="font-bell-mt text-xl font-normal">{total}</b> {orden === 'frascos' ? 'por frascos vendidos' : 'por esencia gastada'}</>
                      : 'no tiene ventas en este período'}
                  </p>
                </div>
                <button type="button" onClick={limpiar} aria-label="Cerrar" className="rounded-lg p-1 text-muted-foreground hover:bg-muted"><X className="h-5 w-5" /></button>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <div className="rounded-xl border border-border bg-card px-3 py-2.5"><p className="text-[11.5px] text-muted-foreground">Frascos vendidos</p><p className="text-[15px] font-semibold tabular-nums">{fmt(b.frascos)}</p><p className="text-[11.5px] text-muted-foreground">en {plural(b.pedidos, 'pedido', 'pedidos')}</p></div>
                <div className="rounded-xl border border-border bg-card px-3 py-2.5"><p className="text-[11.5px] text-muted-foreground">Esencia gastada</p><p className="text-[15px] font-semibold tabular-nums">{fmtG(b.gramos)}</p><p className="text-[11.5px] text-muted-foreground">según la receta</p></div>
                <div className="rounded-xl border border-border bg-card px-3 py-2.5"><p className="text-[11.5px] text-muted-foreground">Del total vendido</p><p className="text-[15px] font-semibold tabular-nums">{totF ? fmt((b.frascos / totF) * 100) : 0} %</p><p className="text-[11.5px] text-muted-foreground">de los frascos</p></div>
                <div className="rounded-xl border border-border bg-card px-3 py-2.5"><p className="text-[11.5px] text-muted-foreground">El otro orden</p>
                  <p className="mt-1 text-[13px]">{b.frascos > 0 ? <>Puesto <b>{orden === 'frascos' ? b.pEsencia : b.pFrascos}</b> {orden === 'frascos' ? 'en esencia gastada' : 'en frascos vendidos'}</> : '—'}</p></div>
              </div>
              {b.por_tamano.length > 0 && <div className="mt-3"><Tamanos f={b} conGramos /></div>}
            </div>
          )}

          {/* Cifras */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Card><CardContent className="p-4"><p className="text-[11.5px] font-medium text-muted-foreground">Fragancias en el catálogo</p><p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmt(total)}</p><p className="text-xs text-muted-foreground">{fmt(conVentas)} con ventas · {fmt(total - conVentas)} sin ventas</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-[11.5px] font-medium text-muted-foreground">Frascos vendidos</p><p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmt(totF)}</p><p className="text-xs text-muted-foreground">todos los tamaños</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-[11.5px] font-medium text-muted-foreground">Esencia gastada</p><p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmtG(totG)}</p><p className="text-xs text-muted-foreground">según la receta de cada tamaño</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-[11.5px] font-medium text-muted-foreground">{orden === 'frascos' ? 'La más vendida' : 'La que más esencia gasta'}</p>
              <p className="mt-1 line-clamp-2 font-bell-mt text-[17px] leading-tight md:text-lg">{primera && primera.frascos > 0 ? primera.nombre : '—'}</p>
              <p className="text-xs text-muted-foreground">{primera && primera.frascos > 0 ? (orden === 'frascos' ? plural(primera.frascos, 'frasco', 'frascos') : fmtG(primera.gramos)) : 'sin ventas'}</p></CardContent></Card>
          </div>

          {sinReceta > 0 && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {fmt(sinReceta)} frasco(s) vendido(s) no tienen receta con esencia para su tamaño: cuentan en frascos pero no suman gramos.
            </p>
          )}

          {/* Tabla: tablet acostada y PC */}
          <Card className="hidden overflow-hidden lg:block">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-border bg-[#fbf7f0] text-left text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                  <th className="px-3.5 py-2.5 font-semibold">Puesto</th>
                  <th className="px-3.5 py-2.5 font-semibold">Fragancia</th>
                  <th className="px-3.5 py-2.5 font-semibold">Por tamaño</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">{orden === 'frascos' ? 'Frascos' : 'Esencia gastada'}</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">{orden === 'frascos' ? 'Esencia gastada' : 'Frascos'}</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Pedidos</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => {
                  if ('salto' in it) return <tr key={`s${i}`}><td colSpan={6} className="bg-[#fbf7f0] px-3.5 py-2 text-muted-foreground">···</td></tr>;
                  if ('sinVentas' in it) return <tr key={`v${i}`}><td colSpan={6} className="bg-[#fbf7f0] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Sin ventas en este período</td></tr>;
                  const f = it;
                  const cero = f.frascos === 0;
                  const p = puesto(f);
                  const ancho = orden === 'frascos' ? (f.frascos / maxF) * 100 : (f.gramos / maxG) * 100;
                  return (
                    <tr key={f.id} className={`border-b border-[#f0e9de] last:border-0 ${f.id === marcada ? 'bg-[#fbf3e2]' : ''} ${cero ? 'text-muted-foreground' : ''}`}>
                      <td className="whitespace-nowrap px-3.5 py-2.5"><span className={`font-bell-mt text-xl leading-none ${p <= 3 && !cero ? 'text-[#a8874a]' : ''}`}>{cero ? '—' : p}</span><span className="ml-1 text-[11px] text-muted-foreground">de {total}</span></td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold">{f.nombre}</p>
                        {(f.nombre_mirra || !f.visible) && <p className="text-xs text-muted-foreground">{f.nombre_mirra}{f.nombre_mirra && !f.visible ? ' · ' : ''}{!f.visible ? 'Oculto en la tienda' : ''}</p>}
                      </td>
                      <td className="px-3.5 py-2.5"><Tamanos f={f} /></td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center justify-end gap-2.5">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#f0e8db]"><i className={`block h-full rounded-full ${orden === 'frascos' ? 'bg-foreground' : 'bg-[#a8874a]'}`} style={{ width: `${ancho}%` }} /></div>
                          <span className="min-w-[48px] text-right font-semibold tabular-nums">{orden === 'frascos' ? fmt(f.frascos) : fmtG(f.gramos)}</span>
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">{orden === 'frascos' ? fmtG(f.gramos) : fmt(f.frascos)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">{fmt(f.pedidos)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex justify-between gap-3 border-t border-border bg-[#fbf7f0] px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>Mostrando {Math.min(mostrar, total)} de {total} fragancias</span>
              <span>Solo pedidos completados con pago · sin regalías</span>
            </div>
          </Card>

          {/* Tarjetas: teléfono y tablet de pie */}
          <div className="space-y-2 lg:hidden">
            {items.map((it, i) => {
              if ('salto' in it) return <p key={`s${i}`} className="px-1 pt-2 text-center text-muted-foreground">···</p>;
              if ('sinVentas' in it) return <p key={`v${i}`} className="px-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Sin ventas en este período</p>;
              const f = it;
              const cero = f.frascos === 0;
              const p = puesto(f);
              const ancho = orden === 'frascos' ? (f.frascos / maxF) * 100 : (f.gramos / maxG) * 100;
              return (
                <div key={f.id} className={`flex items-start gap-3 rounded-2xl border p-3 ${f.id === marcada ? 'border-[#dcc89f] bg-[#fdf7ea]' : 'border-border bg-card'} ${cero ? 'opacity-75' : ''}`}>
                  <div className="w-11 shrink-0 pt-0.5 text-center">
                    <p className={`font-bell-mt text-xl leading-none ${p <= 3 && !cero ? 'text-[#a8874a]' : ''}`}>{cero ? '—' : p}</p>
                    <p className="mt-1 text-[10.5px] text-muted-foreground">de {total}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="min-w-0 text-[13.5px] font-semibold">{f.nombre}</p>
                      <p className="shrink-0 text-[13.5px] font-semibold tabular-nums">
                        {orden === 'frascos' ? <>{fmt(f.frascos)} <span className="font-medium text-muted-foreground">{f.frascos === 1 ? 'frasco' : 'frascos'}</span></> : fmtG(f.gramos)}
                      </p>
                    </div>
                    {(f.nombre_mirra || !f.visible) && <p className="text-xs text-muted-foreground">{f.nombre_mirra}{f.nombre_mirra && !f.visible ? ' · ' : ''}{!f.visible ? 'Oculto en la tienda' : ''}</p>}
                    <div className="my-1.5 h-[5px] overflow-hidden rounded-full bg-[#f0e8db]"><i className={`block h-full rounded-full ${orden === 'frascos' ? 'bg-foreground' : 'bg-[#a8874a]'}`} style={{ width: `${ancho}%` }} /></div>
                    <Tamanos f={f} />
                    <p className="mt-1 text-xs text-muted-foreground">{orden === 'frascos' ? `${fmtG(f.gramos)} de esencia` : plural(f.frascos, 'frasco', 'frascos')} · {plural(f.pedidos, 'pedido', 'pedidos')}</p>
                  </div>
                </div>
              );
            })}
            <p className="px-1 text-xs text-muted-foreground">Mostrando {Math.min(mostrar, total)} de {total} · solo pedidos completados con pago, sin regalías</p>
          </div>

          {mostrar < total && (
            <Button type="button" variant="outline" className="h-11 w-full" onClick={() => setMostrar((m) => m + POR_PAGINA)}>
              Ver {Math.min(POR_PAGINA, total - mostrar)} más
            </Button>
          )}

          <p className="text-xs text-muted-foreground">La esencia gastada se calcula con la receta actual de cada tamaño (Fórmulas): frascos vendidos × gramos de esencia de ese tamaño. Si una receta cambió, las ventas viejas se calculan con la de hoy.</p>
        </div>
      )}
    </div>
  );
}
