import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle, ArrowLeftRight, Boxes, ChevronDown, Download, FlaskConical, LockOpen, PackageCheck, RotateCcw, Search, SlidersHorizontal, Truck, X,
} from 'lucide-react';
import { Layout } from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EsenciaApartada, type Apartado } from '@/components/EsenciaApartada';
import { getHistorialProducto, getHistorialProductos } from '@/integrations/api';

// Operaciones → Movimientos (2026-12-05): cada entrada y salida de una esencia, un perfume terminado
// u otra materia prima: cuándo, qué pasó, cuánto, cuánto quedó y quién. "Revisar" (ámbar) = ajustes
// manuales. "Apartado soltado" = un pedido dejó libre esencia sin usarla (el inventario no cambia).
// "Función quitada" = producción sin pedido (Producir desde Fórmulas, ya no existe).

interface ProductoH { id: number; nombre: string; nombre_mirra: string | null; clase: 'esencia' | 'perfume' | 'otro'; unidad: string; hay: number; movimientos: number }
interface Mov {
  id: number; fecha: string; cantidad: number; quedo: number; almacen: string | null; usuario: string | null; motivo: string;
  tipo: string; titulo: string; detalle: string; pedido_id: number | null; ml: number | null; revisar: boolean; antiguo: boolean;
}
interface Historial { apartado?: Apartado | null; producto: Omit<ProductoH, 'movimientos'>; inicial: number; movimientos: Mov[] }

type Periodo = 'mes' | 'pasado' | '3m' | 'todo';
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'mes', label: 'Este mes' },
  { id: 'pasado', label: 'Mes pasado' },
  { id: '3m', label: 'Últimos 3 meses' },
  { id: 'todo', label: 'Desde siempre' },
];
const TIPOS: { id: string; label: string }[] = [
  { id: 'carga', label: 'Cargas' },
  { id: 'produccion', label: 'Producción' },
  { id: 'entrega', label: 'Entregados' },
  { id: 'cancelacion', label: 'Cancelaciones' },
  { id: 'activacion', label: 'Activaciones' },
  { id: 'ajuste', label: 'Ajustes' },
  { id: 'soltado', label: 'Apartado soltado' },
  { id: 'antiguo', label: 'Sin pedido (antiguo)' },
  { id: 'otro', label: 'Otros' },
];
const SIN_DATO = '__sin__';
const POR_PAGINA = 30;

const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function fechasDe(p: Periodo): [string, string] {
  const hoy = new Date();
  const y = hoy.getFullYear(), m = hoy.getMonth();
  if (p === 'mes') return [dia(new Date(y, m, 1)), ''];
  if (p === 'pasado') return [dia(new Date(y, m - 1, 1)), dia(new Date(y, m, 0))];
  if (p === '3m') return [dia(new Date(y, m - 2, 1)), ''];
  return ['', ''];
}
const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const fmtN = (n: number) => Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 });
// Unidad corta para mostrar: g, ml o nada (frascos / unidades)
const unidadDe = (p?: { clase: string; unidad: string } | null) => {
  if (!p) return '';
  if (p.clase === 'perfume') return '';
  const u = String(p.unidad || '').toLowerCase();
  if (u === 'g' || u === 'gr' || u === 'gramos') return 'g';
  if (u === 'ml') return 'ml';
  return p.clase === 'esencia' ? 'g' : '';
};
const conUnidad = (n: number, u: string) => `${fmtN(n)}${u ? ` ${u}` : ''}`;
const conSigno = (n: number, u: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${conUnidad(Math.abs(n), u)}`;
const fechaCorta = (f: string) => new Date(f).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' }).replace('.', '');
const hora = (f: string) => new Date(f).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' });
function nombreDia(f: string) {
  const d = new Date(f);
  const hoy = new Date();
  const ayer = new Date(); ayer.setDate(hoy.getDate() - 1);
  if (dia(d) === dia(hoy)) return 'Hoy';
  if (dia(d) === dia(ayer)) return 'Ayer';
  const t = d.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === hoy.getFullYear() ? undefined : 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const iniciales = (n: string) => n.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';

function Icono({ tipo }: { tipo: string }) {
  const c = 'h-4 w-4';
  if (tipo === 'carga') return <Boxes className={c} />;
  if (tipo === 'produccion' || tipo === 'antiguo') return <FlaskConical className={c} />;
  if (tipo === 'entrega') return <Truck className={c} />;
  if (tipo === 'cancelacion') return <RotateCcw className={c} />;
  if (tipo === 'activacion') return <PackageCheck className={c} />;
  if (tipo === 'soltado') return <LockOpen className={c} />;
  if (tipo === 'ajuste') return <SlidersHorizontal className={c} />;
  return <ArrowLeftRight className={c} />;
}

// Cantidad del movimiento; lo soltado no mueve el inventario
function Cantidad({ m, u }: { m: Mov; u: string }) {
  if (m.tipo === 'soltado') return <span className="text-[12.5px] font-medium text-muted-foreground">sin cambio</span>;
  return <>{conSigno(m.cantidad, u)}</>;
}

function Etiquetas({ m }: { m: Mov }) {
  return (
    <>
      {m.revisar && <span className="ml-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#fbf1dc] px-2 py-px align-[1px] text-[11px] font-semibold text-[#9a6a12]"><AlertCircle className="h-3 w-3" />Revisar</span>}
      {m.antiguo && <span className="ml-1.5 whitespace-nowrap rounded-full bg-[#efe9df] px-2 py-px align-[1px] text-[11px] font-semibold text-[#7d7266]">Función quitada</span>}
    </>
  );
}

function Detalle({ m }: { m: Mov }) {
  const partes: ReactNode[] = [];
  if (m.pedido_id) partes.push(<span key="p">Pedido <b className="font-medium text-foreground underline decoration-[#a8874a] underline-offset-[3px]">#{m.pedido_id}</b></span>);
  if (m.detalle) partes.push(<span key="d">{m.detalle}</span>);
  if (m.ml) partes.push(<span key="m">{fmtN(m.ml)} ml</span>);
  if (partes.length === 0 && m.almacen) partes.push(<span key="a">{m.almacen}</span>);
  return <>{partes.map((p, i) => <span key={i}>{i > 0 ? ' · ' : ''}{p}</span>)}</>;
}

function Quien({ u, chico = false }: { u: string | null; chico?: boolean }) {
  if (!u) return <span className="italic text-[#b2a797]">sin dato</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`grid place-items-center rounded-full bg-[#2b2622] font-semibold text-[#f3e7d0] ${chico ? 'h-5 w-5 text-[9px]' : 'h-6 w-6 text-[10px]'}`}>{iniciales(u)}</span>
      {u.replace(/@.*/, '')}
    </span>
  );
}

// Gráfico de escalones: cuánto había a lo largo del periodo (una sola serie, con cruz y globito)
function Grafico({ puntos, unidad, titulo }: { puntos: { t: number; v: number; m?: Mov }[]; unidad: string; titulo: string }) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(600);
  const [sel, setSel] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAncho(el.clientWidth));
    ro.observe(el);
    setAncho(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const alto = ancho < 700 ? 140 : 190;
  const iz = 40, de = 8, ar = 10, ab = 22;
  if (puntos.length < 2) return null;
  const t0 = puntos[0].t, t1 = Math.max(puntos[puntos.length - 1].t, t0 + 1);
  const vMax = Math.max(1, ...puntos.map((p) => p.v));
  const paso = (() => { const b = vMax / 2; const e = Math.pow(10, Math.floor(Math.log10(b))); const f = b / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; })();
  const tope = paso * 2;
  const x = (t: number) => iz + ((t - t0) / (t1 - t0)) * (ancho - iz - de);
  const y = (v: number) => ar + (1 - Math.max(0, v) / tope) * (alto - ar - ab);
  let d = `M${x(puntos[0].t)},${y(puntos[0].v)}`;
  for (let i = 1; i < puntos.length; i++) d += ` H${x(puntos[i].t)} V${y(puntos[i].v)}`;
  const area = `${d} V${y(0)} H${x(puntos[0].t)} Z`;
  // Marcas del eje de tiempo: el 1 y el 15 de cada mes del periodo
  const marcas: number[] = [];
  const ini = new Date(t0); const c = new Date(ini.getFullYear(), ini.getMonth(), 1);
  while (c.getTime() <= t1) {
    for (const dd of [1, 15]) { const tt = new Date(c.getFullYear(), c.getMonth(), dd).getTime(); if (tt >= t0 && tt <= t1) marcas.push(tt); }
    c.setMonth(c.getMonth() + 1);
  }
  const mostrar = marcas.length > 6 ? marcas.filter((_, i) => i % Math.ceil(marcas.length / 6) === 0) : marcas;
  const mover = (cx: number) => {
    const r = caja.current?.getBoundingClientRect();
    if (!r) return;
    const px = cx - r.left;
    let mejor = 0, dist = Infinity;
    puntos.forEach((p, i) => { const dd2 = Math.abs(x(p.t) - px); if (dd2 < dist) { dist = dd2; mejor = i; } });
    setSel(mejor);
  };
  const p = sel != null ? puntos[sel] : null;
  return (
    <Card className="p-4 pb-2">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h3 className="font-sans text-[13.5px] font-semibold">{titulo}</h3>
        {puntos.some((q) => q.m?.revisar) && <span className="text-xs text-muted-foreground">Puntos ámbar: ajustes manuales</span>}
      </div>
      <div
        ref={caja}
        className="relative touch-pan-y"
        onMouseMove={(e) => mover(e.clientX)}
        onMouseLeave={() => setSel(null)}
        onTouchStart={(e) => mover(e.touches[0].clientX)}
        onTouchMove={(e) => mover(e.touches[0].clientX)}
      >
        <svg width={ancho} height={alto} role="img" aria-label={titulo} className="block overflow-visible">
          {[0, paso, tope].map((v) => (
            <g key={v}>
              <line x1={iz} x2={ancho - de} y1={y(v)} y2={y(v)} stroke="#efe7da" />
              <text x={iz - 6} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">{fmtN(v)}</text>
            </g>
          ))}
          {mostrar.map((t) => (
            <text key={t} x={x(t)} y={alto - 4} textAnchor="middle" className="fill-muted-foreground text-[11px]">{new Date(t).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' }).replace('.', '')}</text>
          ))}
          <path d={area} fill="#a8874a" opacity={0.1} />
          <path d={d} fill="none" stroke="#2b2622" strokeWidth={2} strokeLinejoin="round" />
          {puntos.filter((q) => q.m?.revisar).map((q) => <circle key={q.m!.id} cx={x(q.t)} cy={y(q.v)} r={4} fill="#9a6a12" stroke="#fffdf9" strokeWidth={2} />)}
          {p && (
            <g>
              <line x1={x(p.t)} x2={x(p.t)} y1={ar} y2={alto - ab} stroke="#6b6258" strokeDasharray="3 3" />
              <circle cx={x(p.t)} cy={y(p.v)} r={4.5} fill={p.m?.revisar ? '#9a6a12' : '#2b2622'} stroke="#fffdf9" strokeWidth={2} />
            </g>
          )}
        </svg>
        {p && (
          <div
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-[#2b2622] px-2.5 py-1.5 text-xs leading-snug text-[#f7efe2] shadow-lg"
            style={{ left: Math.min(Math.max(x(p.t), 90), ancho - 90), top: y(p.v) - 8, transform: 'translate(-50%, -100%)' }}
          >
            <b className="text-white">{conUnidad(p.v, unidad)}</b>
            <br />
            {p.m ? <>{fechaCorta(p.m.fecha)} · {p.m.titulo} {conSigno(p.m.cantidad, unidad)}</> : new Date(p.t).toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })}
          </div>
        )}
      </div>
    </Card>
  );
}

export default function Movimientos() {
  const [params, setParams] = useSearchParams();
  const productoId = Number(params.get('producto')) || null;
  const [periodo, setPeriodo] = useState<Periodo>('3m');
  const [usuario, setUsuario] = useState('');
  const [tipo, setTipo] = useState('');
  const [texto, setTexto] = useState('');
  const [abierta, setAbierta] = useState(false);
  const [mostrar, setMostrar] = useState(POR_PAGINA);

  const productos = useQuery<ProductoH[]>({ queryKey: ['historial-productos'], queryFn: getHistorialProductos, staleTime: 60_000 });
  const elegido = productos.data?.find((p) => p.id === productoId) || null;
  const [desde, hasta] = fechasDe(periodo);
  const historial = useQuery<Historial>({
    queryKey: ['historial', productoId, desde, hasta],
    queryFn: () => getHistorialProducto(productoId!, desde || undefined, hasta || undefined),
    enabled: !!productoId,
  });

  useEffect(() => { setTexto(elegido ? elegido.nombre : ''); }, [elegido?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMostrar(POR_PAGINA); }, [productoId, periodo, usuario, tipo]);

  const sugerencias = useMemo(() => {
    const t = normal(texto.trim());
    const lista = productos.data || [];
    const base = t && texto !== elegido?.nombre ? lista.filter((p) => normal(`${p.nombre} ${p.nombre_mirra || ''}`).includes(t)) : lista.filter((p) => p.movimientos > 0);
    // Primero esencias y perfumes
    const orden = { esencia: 0, perfume: 1, otro: 2 } as const;
    return [...base].sort((a, b) => orden[a.clase] - orden[b.clase]).slice(0, 12);
  }, [texto, productos.data, elegido?.nombre]);

  const elegir = (p: ProductoH) => {
    setParams({ producto: String(p.id) }, { replace: true });
    setTexto(p.nombre);
    setAbierta(false);
    setTipo('');
    setUsuario('');
  };

  const h = historial.data;
  const prod = h?.producto || elegido;
  const u = unidadDe(prod);
  const todos = h?.movimientos || [];
  const usuarios = useMemo(() => Array.from(new Set(todos.map((m) => m.usuario).filter(Boolean) as string[])).sort(), [todos]);
  const porUsuario = todos.filter((m) => !usuario || (usuario === SIN_DATO ? !m.usuario : m.usuario === usuario));
  const filtrados = porUsuario.filter((m) => !tipo || m.tipo === tipo);
  const cuentas = new Map<string, number>();
  porUsuario.forEach((m) => cuentas.set(m.tipo, (cuentas.get(m.tipo) || 0) + 1));
  const entro = porUsuario.filter((m) => m.cantidad > 0).reduce((s, m) => s + m.cantidad, 0);
  const salio = porUsuario.filter((m) => m.cantidad < 0).reduce((s, m) => s - m.cantidad, 0);
  const revisar = porUsuario.filter((m) => m.revisar);
  const revisarCant = revisar.reduce((s, m) => s + Math.abs(m.cantidad), 0);
  const visibles = filtrados.slice(0, mostrar);

  // Puntos del gráfico: lo que había al empezar, cada movimiento y hoy
  const puntos = useMemo(() => {
    if (!h) return [];
    const cron = h.movimientos.filter((m) => m.tipo !== 'soltado').reverse();
    const inicio = desde ? new Date(`${desde}T00:00:00`).getTime() : (cron[0] ? new Date(cron[0].fecha).getTime() - 3600_000 : Date.now() - 86400_000);
    const fin = hasta ? Math.min(new Date(`${hasta}T23:59:59`).getTime(), Date.now()) : Date.now();
    // Nunca empezar después del primer movimiento (la línea se saldría del gráfico)
    const primero = cron[0] ? new Date(cron[0].fecha).getTime() : inicio;
    const pts: { t: number; v: number; m?: Mov }[] = [{ t: Math.min(inicio, primero), v: h.inicial }];
    cron.forEach((m) => pts.push({ t: new Date(m.fecha).getTime(), v: m.quedo, m }));
    pts.push({ t: Math.max(fin, pts[pts.length - 1].t), v: pts[pts.length - 1].v });
    return pts;
  }, [h, desde, hasta]);

  const tituloGraf = prod?.clase === 'perfume' ? 'Perfumes preparados en el almacén' : prod?.clase === 'esencia' ? 'Gramos de esencia en el almacén' : `Existencia${u ? ` (${u})` : ''}`;

  const descargar = async () => {
    if (!prod) return;
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Movimientos');
    ws.addRow([`Movimientos · ${prod.nombre} · ${PERIODOS.find((p) => p.id === periodo)?.label}`]).font = { bold: true };
    const ap = h?.apartado;
    ws.addRow([ap ? `En el sistema: ${conUnidad(ap.hay, u)} · Apartado: ${conUnidad(ap.apartado, u)} · Libre: ${conUnidad(ap.libre, u)}` : `Hay ahora: ${conUnidad(prod.hay, u)}`]);
    ws.addRow([]);
    ws.addRow(['Fecha', 'Hora', 'Qué pasó', 'Detalle', 'Pedido', 'Cantidad', 'Quedó', 'Quién', 'Almacén', 'Texto guardado']).font = { bold: true };
    for (const m of filtrados) {
      ws.addRow([m.fecha.slice(0, 10), hora(m.fecha), m.titulo + (m.revisar ? ' (revisar)' : '') + (m.antiguo ? ' (función quitada)' : ''), [m.detalle, m.ml ? `${m.ml} ml` : ''].filter(Boolean).join(' · '), m.pedido_id || '', m.cantidad, m.quedo, m.usuario || 'sin dato', m.almacen || '', m.motivo]);
    }
    [12, 10, 30, 30, 9, 10, 10, 18, 22, 40].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `movimientos-${prod.id}-${dia(new Date())}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // Tarjetas del teléfono agrupadas por día
  const grupos: { dia: string; movs: Mov[] }[] = [];
  visibles.forEach((m) => {
    const k = m.fecha.slice(0, 10);
    const g = grupos[grupos.length - 1];
    if (g && g.dia === k) g.movs.push(m); else grupos.push({ dia: k, movs: [m] });
  });

  return (
    <Layout>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[#a8874a]">Operaciones · Inventario</p>
            <h2 className="mt-1 font-bell-mt text-[28px] font-normal leading-tight md:text-[32px]">Movimientos de inventario</h2>
            <p className="text-sm text-muted-foreground">Cada entrada y salida: cuándo, por qué y quién.</p>
          </div>
          {prod && <Button variant="outline" className="h-9" onClick={descargar} disabled={!h}><Download className="h-4 w-4" />Descargar Excel</Button>}
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-[1_1_320px] lg:max-w-[460px]">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
            <input
              value={texto}
              onChange={(e) => { setTexto(e.target.value); setAbierta(true); }}
              onFocus={(e) => { e.target.select(); setAbierta(true); }}
              onBlur={() => setTimeout(() => { setAbierta(false); setTexto(elegido ? elegido.nombre : ''); }, 150)}
              placeholder="Buscar esencia o perfume"
              aria-label="Buscar esencia o perfume"
              className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-9 text-base outline-none focus:border-foreground/40 md:text-[13.5px]"
            />
            <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-muted-foreground" />
            {abierta && (
              <div className="absolute left-0 right-0 top-12 z-20 max-h-80 overflow-auto rounded-xl border border-border bg-card p-1.5 shadow-lg">
                {productos.isLoading && <p className="px-3 py-2.5 text-sm text-muted-foreground">Cargando...</p>}
                {!productos.isLoading && sugerencias.length === 0 && <p className="px-3 py-2.5 text-sm text-muted-foreground">No hay productos con ese nombre</p>}
                {!texto.trim() && sugerencias.length > 0 && <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Con movimientos</p>}
                {sugerencias.map((p) => (
                  <button key={p.id} type="button" onMouseDown={() => elegir(p)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-muted">
                    <span className="min-w-0 truncate">{p.nombre}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{p.clase === 'perfume' ? `perfume · ${fmtN(p.hay)}` : conUnidad(p.hay, unidadDe(p))}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} aria-label="Período" className="h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base md:flex-none md:text-[13px]">
            {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select value={usuario} onChange={(e) => setUsuario(e.target.value)} aria-label="Quién" className="h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base md:flex-none md:text-[13px]">
            <option value="">Todos los usuarios</option>
            {usuarios.map((x) => <option key={x} value={x}>{x.replace(/@.*/, '')}</option>)}
            {todos.some((m) => !m.usuario) && <option value={SIN_DATO}>Sin dato (antes del 4 dic)</option>}
          </select>
        </div>

        {!productoId && (
          <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
            Busca una esencia o un perfume para ver su historial: cargas, producción, entregas, cancelaciones y ajustes.
          </CardContent></Card>
        )}

        {productoId && historial.isLoading && <Card><CardContent className="p-6 text-sm text-muted-foreground">Cargando movimientos...</CardContent></Card>}
        {productoId && historial.isError && <Card><CardContent className="p-6 text-sm text-muted-foreground">No se pudieron cargar los movimientos.</CardContent></Card>}

        {h && prod && (
          <>
            {/* Tipos */}
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
              {[{ id: '', label: 'Todos', n: porUsuario.length }, ...TIPOS.map((t) => ({ ...t, n: cuentas.get(t.id) || 0 })).filter((t) => t.n > 0)].map((t) => (
                <button
                  key={t.id || 'todos'}
                  type="button"
                  onClick={() => setTipo(t.id)}
                  className={`h-[34px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] ${tipo === t.id ? 'border-[#2b2622] bg-[#2b2622] text-[#f3e7d0]' : 'border-border bg-card'}`}
                >
                  {t.label} <span className={tipo === t.id ? 'text-[#cbb994]' : 'text-muted-foreground'}>{t.n}</span>
                </button>
              ))}
            </div>

            {/* Cifras */}
            {h.apartado && <EsenciaApartada datos={h.apartado} />}
            <div className={`grid gap-2.5 ${h.apartado ? 'grid-cols-3 [&_.p-4]:p-3 md:[&_.p-4]:p-4' : 'grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr]'}`}>
              {!h.apartado && <Card><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Hay ahora</p>
                <p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmtN(prod.hay)}{u && <small className="ml-1 font-sans text-[13px] text-muted-foreground">{u}</small>}</p>
                <p className="text-xs text-muted-foreground">{prod.clase === 'perfume' ? 'perfumes preparados en el almacén' : 'en todos los almacenes'}</p>
              </CardContent></Card>}
              <Card><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Entró</p>
                <p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmtN(entro)}{u && <small className="ml-1 font-sans text-[13px] text-muted-foreground">{u}</small>}</p>
                <p className="text-xs text-muted-foreground">{prod.clase === 'perfume' ? 'producidos para pedidos' : 'cargas y devoluciones'}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Salió</p>
                <p className="mt-0.5 font-bell-mt text-[26px] leading-tight">{fmtN(salio)}{u && <small className="ml-1 font-sans text-[13px] text-muted-foreground">{u}</small>}</p>
                <p className="text-xs text-muted-foreground">{prod.clase === 'perfume' ? 'entregados y cancelados' : 'producción y ajustes'}</p>
              </CardContent></Card>
              <Card className={revisar.length ? 'border-[#ead7ae] bg-[#fdf7ea]' : ''}><CardContent className="p-4">
                <p className="text-[11.5px] font-medium text-muted-foreground">Para revisar</p>
                <p className={`mt-0.5 font-bell-mt text-[26px] leading-tight ${revisar.length ? 'text-[#9a6a12]' : ''}`}>{revisar.length}</p>
                <p className="text-xs text-muted-foreground">{revisar.length ? `${conUnidad(revisarCant, u)} en ajustes manuales` : 'sin ajustes manuales'}</p>
              </CardContent></Card>
            </div>

            {todos.length > 0 && <Grafico puntos={puntos} unidad={u} titulo={tituloGraf} />}

            {filtrados.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No hay movimientos en este período.</CardContent></Card>
            ) : (
              <>
                {/* Tabla: PC y tablet acostada */}
                <Card className="hidden overflow-hidden lg:block">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-border bg-[#fbf7f0] text-left text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                        <th className="px-3.5 py-2.5 font-semibold">Fecha</th>
                        <th className="px-3.5 py-2.5 font-semibold">Qué pasó</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">Cantidad</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">Quedó</th>
                        <th className="px-3.5 py-2.5 font-semibold">Quién</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibles.map((m) => (
                        <tr key={m.id} className={`border-b border-[#f0e9de] last:border-0 ${m.revisar ? 'bg-[#fffaf0]' : m.tipo === 'soltado' ? 'bg-[#fbf7f0]' : ''} ${m.antiguo ? 'text-[#7d7266]' : ''}`}>
                          <td className="whitespace-nowrap px-3.5 py-2.5">{fechaCorta(m.fecha)}<br /><span className="text-xs text-muted-foreground">{hora(m.fecha)}</span></td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[9px] bg-[#f1eadf]"><Icono tipo={m.tipo} /></span>
                              <div className="min-w-0">
                                <p className="font-semibold">{m.titulo}<Etiquetas m={m} /></p>
                                <p className="text-xs text-muted-foreground"><Detalle m={m} /></p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums"><Cantidad m={m} u={u} /></td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right tabular-nums text-muted-foreground">{conUnidad(m.quedo, u)}</td>
                          <td className="px-3.5 py-2.5"><Quien u={m.usuario} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex justify-between gap-3 border-t border-border bg-[#fbf7f0] px-3.5 py-2.5 text-xs text-muted-foreground">
                    <span>Mostrando {visibles.length} de {filtrados.length} movimientos</span>
                    <span>Los más recientes primero</span>
                  </div>
                </Card>

                {/* Tarjetas por día: teléfono y tablet de pie */}
                <div className="lg:hidden">
                  {grupos.map((g) => (
                    <div key={g.dia}>
                      <p className="mx-1 mb-2 mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a8874a]">{nombreDia(g.movs[0].fecha)}</p>
                      {g.movs.map((m) => (
                        <div key={m.id} className={`mb-2 flex gap-2.5 rounded-2xl border p-3 ${m.revisar ? 'border-[#ead7ae] bg-[#fdf9f0]' : m.tipo === 'soltado' ? 'border-border bg-[#fbf7f0]' : 'border-border bg-card'} ${m.antiguo ? 'text-[#7d7266]' : ''}`}>
                          <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#f1eadf]"><Icono tipo={m.tipo} /></span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <p className="min-w-0 text-[13.5px] font-semibold">{m.titulo}<Etiquetas m={m} /></p>
                              <p className="shrink-0 font-semibold tabular-nums"><Cantidad m={m} u={u} /></p>
                            </div>
                            <p className="text-xs text-muted-foreground"><Detalle m={m} /></p>
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <Quien u={m.usuario} chico />
                              <span className="whitespace-nowrap">{hora(m.fecha)} · quedó {conUnidad(m.quedo, u)}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                  <p className="px-1 text-xs text-muted-foreground">Mostrando {visibles.length} de {filtrados.length}</p>
                </div>

                {mostrar < filtrados.length && (
                  <Button variant="outline" className="h-11 w-full" onClick={() => setMostrar((n) => n + POR_PAGINA)}>
                    Ver {Math.min(POR_PAGINA, filtrados.length - mostrar)} más
                  </Button>
                )}
              </>
            )}

            <p className="text-xs text-muted-foreground">
              "Quedó" se calcula hacia atrás desde lo que hay hoy. Antes del 4 de diciembre de 2026 el sistema no guardaba quién hizo cada movimiento: esos salen como "sin dato". "Producción sin pedido" solo aparece en el historial viejo: esa función se quitó el 5 de diciembre de 2026.
              {h.apartado && ' "Apartado" es la esencia de los pedidos pendientes que aún no se producen: sigue en el almacén, pero la tienda ya no la vende.'}
            </p>
          </>
        )}
      </div>
    </Layout>
  );
}
