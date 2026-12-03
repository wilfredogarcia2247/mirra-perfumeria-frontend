// Compras de mercancía, otros gastos y otros ingresos del mes, con buscador y filtros.
// El Admin también ve los gastos borrados (quedan guardados) y los puede recuperar.
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { recuperarGastoContable } from '@/integrations/api';
import { GastoContable, Moneda, ResumenContable, diaCorto, mensajeError, montoConEquivalencia, nombreCuenta } from './formato';
import { BotonFoto, Ico, Paginador, recortar, useEsTelefono } from './partes';
import { AccionFila, Quien } from './DiaADia';

type Ingreso = NonNullable<ResumenContable['ingresos']>[number];
type Fila =
  | { tipo: 'gasto'; g: GastoContable; fecha: string; texto: string; moneda: Moneda; cuenta: string | null; quien: string | null }
  | { tipo: 'ingreso'; i: Ingreso; fecha: string; texto: string; moneda: Moneda; cuenta: string | null; quien: string | null };

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const NOMBRE_CLASE: Record<string, string> = { dia: 'Día a día', compra: 'Mercancía', otro: 'Otros', mensual: 'Mensual' };

export default function Movimientos({ r, onEditarGasto, onEditarIngreso, onVerFoto, onCambio }: {
  r: ResumenContable; onEditarGasto: (g: GastoContable) => void; onEditarIngreso: (i: Ingreso) => void; onVerFoto: (url: string) => void;
  onCambio: () => void;
}) {
  const admin = r.vista === 'admin';
  const telefono = useEsTelefono();
  const [buscar, setBuscar] = useState('');
  const [tipo, setTipo] = useState('');
  const [moneda, setMoneda] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [quien, setQuien] = useState('');
  const [pagina, setPagina] = useState(1);
  useEffect(() => setPagina(1), [r.mes, buscar, tipo, moneda, cuenta, quien]);

  const verBorrados = admin && tipo === 'borrados';
  const borrados = r.borrados || [];
  const [recuperando, setRecuperando] = useState<number | null>(null);
  const recuperar = async (g: GastoContable) => {
    setRecuperando(g.id);
    try {
      await recuperarGastoContable(g.id);
      toast.success('Gasto recuperado: vuelve a contar en el mes');
      onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setRecuperando(null); }
  };
  const catNombre = (id: string | null) => r.categorias_dia.find((x) => x.id === id)?.nombre || 'Otros';

  const todas: Fila[] = useMemo(() => {
    if (verBorrados) {
      return borrados.map((g): Fila => ({
        tipo: 'gasto', g, fecha: g.fecha || '', texto: `${g.descripcion || ''} ${g.nota || ''} ${g.guia || ''}`, moneda: g.moneda, cuenta: g.cuenta, quien: g.creado_por_nombre,
      }));
    }
    // La tienda solo ve sus compras de mercancía
    const compras = admin ? r.compras : r.compras.filter((g) => g.creado_por === r.usuario_id);
    const gastos = [...compras, ...(r.otros || [])].map((g): Fila => ({
      tipo: 'gasto', g, fecha: g.fecha || '', texto: `${g.descripcion || ''} ${g.nota || ''}`, moneda: g.moneda, cuenta: g.cuenta, quien: g.creado_por_nombre,
    }));
    const ingresos = (admin ? r.ingresos || [] : []).map((i): Fila => ({
      tipo: 'ingreso', i, fecha: i.fecha, texto: `${i.concepto} ${i.nota || ''}`, moneda: i.moneda, cuenta: i.cuenta, quien: i.creado_por_nombre,
    }));
    return [...gastos, ...ingresos].sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [r, admin, verBorrados, borrados]);

  const quienes = useMemo(() => Array.from(new Set(todas.map((f) => f.quien).filter(Boolean))) as string[], [todas]);
  const q = sinAcentos(buscar.trim());
  const lista = todas.filter((f) => {
    if (q && !sinAcentos(f.texto).includes(q)) return false;
    if (tipo === 'compra' && !(f.tipo === 'gasto' && f.g.clase === 'compra')) return false;
    if (tipo === 'otro' && !(f.tipo === 'gasto' && f.g.clase === 'otro')) return false;
    if (tipo === 'ingreso' && f.tipo !== 'ingreso') return false;
    if (moneda && f.moneda !== moneda) return false;
    if (cuenta && f.cuenta !== cuenta) return false;
    if (quien && f.quien !== quien) return false;
    return true;
  });
  const paginas = Math.max(1, Math.ceil(lista.length / 15));
  const pag = Math.min(pagina, paginas);
  const ver = recortar(lista, pag, telefono);

  return (
    <div className="tarjeta panel bloque">
      <div className="cabp" style={{ marginBottom: 10 }}>
        <div><h2>{admin ? 'Compras de mercancía y otros gastos' : 'Compras de mercancía que anotaste'}</h2>
          <p className="sub" style={{ margin: 0 }}>Lo que no es mensual ni del día a día. Las compras de mercancía van al inventario: se restan poco a poco, en el costo de cada frasco que vendes.</p></div>
      </div>
      <div className="filtros">
        <input className="buscar" placeholder="Buscar: proveedor, frascos, bolsas…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {admin && (
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos los tipos</option><option value="compra">Mercancía</option><option value="otro">Otros gastos</option><option value="ingreso">Otros ingresos</option>
            <option value="borrados">Borrados ({borrados.length})</option>
          </select>
        )}
        <select value={moneda} onChange={(e) => setMoneda(e.target.value)}>
          <option value="">$, Bs y USDT</option><option value="USD">Solo $</option><option value="BS">Solo Bs</option><option value="USDT">Solo USDT</option>
        </select>
        <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
          <option value="">Todas las cuentas</option>
          {r.cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        {admin && quienes.length > 1 && (
          <select value={quien} onChange={(e) => setQuien(e.target.value)}>
            <option value="">Registró: todos</option>
            {quienes.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        )}
      </div>
        {verBorrados && <p className="sub" style={{ margin: '0 0 10px' }}>Los gastos borrados no cuentan en el mes. Quedan guardados aquí con quién y cuándo los borró. "Recuperar" los devuelve a su lugar.</p>}
      <table className="lista">
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Salió de / entró a</th><th className="num">Monto</th><th>Registró</th><th>Factura</th><th /></tr></thead>
        <tbody className="movs">
          {ver.length ? ver.map((f) => {
            if (f.tipo === 'ingreso') {
              const m = montoConEquivalencia(f.i);
              return (
                <tr key={`i${f.i.id}`}>
                  <td>{diaCorto(f.fecha)}{f.fecha === r.hoy ? <> <span className="auto">HOY</span></> : null}</td>
                  <td><span className="tipo ing">Otros ingresos</span></td>
                  <td><div className="des">{f.i.concepto}</div>{f.i.nota ? <div className="det">{f.i.nota}</div> : null}</td>
                  <td>{nombreCuenta(r.cuentas, f.cuenta)}</td>
                  <td className="num"><span className="mon mas">+{m.arriba}{m.abajo ? <small>{m.abajo}</small> : null}</span></td>
                  <td><Quien nombre={f.quien} /></td>
                  <td><span className="sinfoto">—</span></td>
                  <td>{r.cerrado ? <span className="cand" title="Mes cerrado">{Ico.candado}</span>
                    : <button type="button" className="icob" title="Editar" onClick={() => onEditarIngreso(f.i)}>{Ico.lapiz}</button>}</td>
                </tr>
              );
            }
            const g = f.g;
            const m = montoConEquivalencia(g);
            if (verBorrados) {
              return (
                <tr key={`b${g.id}`} className="borr">
                  <td>{diaCorto(f.fecha)}</td>
                  <td><span className="tipo gris">{NOMBRE_CLASE[g.clase] || 'Gasto'}</span>
                    {g.clase === 'dia' ? <div className="det">{catNombre(g.categoria)}</div> : null}</td>
                  <td><div className="des">{g.descripcion || catNombre(g.categoria)}</div>
                    <div className="det">Borrado {g.borrado_cuando ? `el ${diaCorto(g.borrado_cuando.slice(0, 10))} a las ${g.borrado_cuando.slice(11)}` : ''}{g.borrado_por_nombre ? ` por ${g.borrado_por_nombre}` : ''}</div></td>
                  <td>{nombreCuenta(r.cuentas, f.cuenta)}</td>
                  <td className="num"><span className="mon tachado">{m.arriba}{m.abajo ? <small>{m.abajo}</small> : null}</span></td>
                  <td><Quien nombre={f.quien} /></td>
                  <td><BotonFoto url={g.foto_url} onVer={onVerFoto} /></td>
                  <td>{r.cerrado ? <span className="cand" title="Mes cerrado">{Ico.candado}</span>
                    : <button type="button" className="btn sec peq" disabled={recuperando === g.id} onClick={() => recuperar(g)}>{recuperando === g.id ? 'Recuperando…' : 'Recuperar'}</button>}</td>
                </tr>
              );
            }
            return (
              <tr key={`g${g.id}`}>
                <td>{diaCorto(f.fecha)}{f.fecha === r.hoy ? <> <span className="auto">HOY</span></> : null}</td>
                <td><span className={`tipo${g.clase === 'compra' ? ' inv' : ''}`}>{g.clase === 'compra' ? 'Mercancía' : 'Otros'}</span>
                  {g.clase === 'compra' ? <div className="det">Va al inventario</div> : null}</td>
                <td><div className="des">{g.descripcion}</div>{g.nota ? <div className="det">{g.nota}</div> : null}</td>
                <td>{nombreCuenta(r.cuentas, f.cuenta)}</td>
                <td className="num"><span className="mon">{m.arriba}{m.abajo ? <small>{m.abajo}</small> : null}</span></td>
                <td><Quien nombre={f.quien} /></td>
                <td><BotonFoto url={g.foto_url} onVer={onVerFoto} /></td>
                <td><AccionFila r={r} g={g} onEditar={() => onEditarGasto(g)} /></td>
              </tr>
            );
          }) : (
            <tr><td colSpan={8} className="vacio">{todas.length ? 'Nada coincide con la búsqueda.' : verBorrados ? 'No se ha borrado ningún gasto este mes.' : 'Aún no hay compras ni otros gastos este mes.'}</td></tr>
          )}
        </tbody>
      </table>
      <div style={{ border: '1px solid var(--linea)', borderTop: 0, borderRadius: '0 0 12px 12px', overflow: 'hidden' }}>
        <Paginador total={lista.length} pagina={pag} telefono={telefono} irA={setPagina} />
      </div>
    </div>
  );
}
