// Gastos del día a día de la tienda (envíos MRW / Zoom, papelería, agua, otros): totales del mes y relación con filtro por semana.
import React, { useEffect, useMemo, useState } from 'react';
import { GastoContable, ResumenContable, diaCorto, iniciales, montoConEquivalencia, nombreCuenta, nombreMesSolo, semanasParaFiltro, usd2 } from './formato';
import { BotonFoto, Ico, Paginador, recortar, useEsTelefono } from './partes';

const META: Record<string, { nombre: string; uni: [string, string]; ico: React.ReactNode }> = {
  mrw: { nombre: 'Envíos (MRW / Zoom)', uni: ['gasto', 'gastos'], ico: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></> },
  delivery: { nombre: 'Delivery a clientes', uni: ['pago', 'pagos'], ico: <><circle cx="6" cy="17" r="2.4" /><circle cx="18" cy="17" r="2.4" /><path d="M8.4 17h7.2M15.6 17l-2-9h3M6 14.6V11h8.3M4 8h5v3H4z" /></> },
  papeleria: { nombre: 'Papelería', uni: ['compra', 'compras'], ico: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7" /> },
  agua: { nombre: 'Agua', uni: ['botellón', 'botellones'], ico: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /> },
  otros: { nombre: 'Otros', uni: ['gasto', 'gastos'], ico: <><circle cx="6" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18" cy="12" r="1.6" /></> },
};
const ORDEN = ['mrw', 'delivery', 'papeleria', 'agua', 'otros'];

/** ¿Puede corregirlo quien mira? Admin: si el mes está abierto. Tienda: solo lo suyo y del mismo día. */
export function puedeCorregir(r: ResumenContable, g: GastoContable): boolean {
  if (r.cerrado) return false;
  if (r.vista === 'admin') return true;
  return g.creado_por === r.usuario_id && g.creado_dia === r.hoy;
}

export function AccionFila({ r, g, onEditar }: { r: ResumenContable; g: GastoContable; onEditar: () => void }) {
  if (r.cerrado) return <span className="cand" title="Mes cerrado">{Ico.candado}</span>;
  if (!puedeCorregir(r, g)) return <span className="cand" title="Solo se corrige el mismo día. Pídele al Admin que lo cambie.">{Ico.candado}</span>;
  return <button type="button" className="icob" title="Editar" onClick={onEditar}>{Ico.lapiz}</button>;
}

export function Quien({ nombre }: { nombre: string | null | undefined }) {
  return <span className="quien"><span className="av">{iniciales(nombre)}</span>{nombre || '—'}</span>;
}

export default function DiaADia({ r, onAnotar, onEditar, onVerFoto }: {
  r: ResumenContable; onAnotar: (chip: string) => void; onEditar: (g: GastoContable) => void; onVerFoto: (url: string) => void;
}) {
  const telefono = useEsTelefono();
  const [sel, setSel] = useState('mrw');
  const [semana, setSemana] = useState(-1);
  const [pagina, setPagina] = useState(1);
  useEffect(() => { setSemana(-1); setPagina(1); }, [r.mes]);

  const porCat = useMemo(() => {
    const m: Record<string, GastoContable[]> = { mrw: [], delivery: [], papeleria: [], agua: [], otros: [] };
    for (const g of r.dia) (m[g.categoria || 'otros'] || m.otros).push(g);
    for (const k of ORDEN) m[k].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id);
    return m;
  }, [r.dia]);
  const suma = (l: GastoContable[]) => l.reduce((s, g) => s + g.monto_usd, 0);
  const semanas = useMemo(() => semanasParaFiltro(r.mes), [r.mes]);
  const todo = porCat[sel] || [];
  const lista = semana < 0 ? todo : todo.filter((g) => (g.fecha || '') >= semanas[semana].desde && (g.fecha || '') <= semanas[semana].hasta);
  const paginas = Math.max(1, Math.ceil(lista.length / 15));
  const pag = Math.min(pagina, paginas);
  const ver = recortar(lista, pag, telefono);
  const meta = META[sel];
  const mesTxt = nombreMesSolo(r.mes);

  return (
    <div className="tarjeta panel bloque">
      <div className="cabp" style={{ marginBottom: 12 }}>
        <div><h2>Gastos del día a día <span className="muted" style={{ fontSize: 16 }}>(tienda)</span></h2>
          <p className="sub" style={{ margin: 0 }}>La tienda los anota en el momento. La relación y el total del mes se arman solos.</p></div>
        {r.vista === 'admin' && !r.cerrado && (
          <button type="button" className="btn peq" onClick={() => onAnotar(`dia:${sel}`)}>
            <svg className="ico" viewBox="0 0 24 24" style={{ width: 16, height: 16 }}><path d="M12 5v14M5 12h14" /></svg>Anotar gasto de tienda</button>
        )}
      </div>
      <div className="dias">
        {ORDEN.map((k) => {
          const l = porCat[k];
          const n = l.length;
          return (
            <button type="button" key={k} className={`dia${k === sel ? ' on' : ''}`} onClick={() => { setSel(k); setSemana(-1); setPagina(1); }}>
              <span className="nd"><svg className="ico" viewBox="0 0 24 24">{META[k].ico}</svg>{META[k].nombre}</span>
              <b>{usd2(suma(l))}</b>
              {k === 'delivery' && <small>No resta: lo paga el cliente</small>}
              <small>{n ? `${n} ${META[k].uni[n === 1 ? 0 : 1]} · último el ${diaCorto(l[0].fecha)}` : 'Nada anotado aún'}</small>
              <span className="vr">{k === sel ? 'Viendo la relación ↓' : 'Ver relación'}</span>
            </button>
          );
        })}
      </div>
      <div className="rel relDia">
        <div className="cr"><b>Relación: {meta.nombre} · {mesTxt}</b>
          <span>{todo.length} {meta.uni[todo.length === 1 ? 0 : 1]} · total del mes <b style={{ color: 'var(--tinta)' }}>{usd2(suma(todo))}</b> (se suma solo)</span></div>
        <div className="semf"><span>Ver</span>
          <button type="button" className={semana < 0 ? 'on' : ''} onClick={() => { setSemana(-1); setPagina(1); }}>Todo el mes</button>
          {semanas.map((s, k) => (
            <button type="button" key={s.desde} className={k === semana ? 'on' : ''} onClick={() => { setSemana(k); setPagina(1); }}>{s.etiqueta}</button>
          ))}
          {semana >= 0 && <em style={{ fontStyle: 'normal', fontSize: 12, color: 'var(--suave)', marginLeft: 'auto' }}>Esta semana: <b style={{ color: 'var(--tinta)' }}>{usd2(suma(lista))}</b></em>}
        </div>
        <table className="lista">
          <thead><tr><th>Fecha</th><th>Descripción</th><th className="num">Monto</th><th>Registró</th><th>Recibo</th><th /></tr></thead>
          <tbody>
            {ver.length ? ver.map((g) => {
              const m = montoConEquivalencia(g);
              return (
                <tr key={g.id}>
                  <td>{diaCorto(g.fecha)}{g.fecha === r.hoy ? <> <span className="auto">HOY</span></> : null}</td>
                  <td><div className="des">{g.descripcion || meta.nombre}</div>{g.guia ? <div className="det">Guía {g.guia}</div> : null}{sel === 'delivery' && g.cuenta ? <div className="det">Salió de {nombreCuenta(r.cuentas, g.cuenta)}</div> : null}</td>
                  <td className="num"><span className="mon">{m.arriba}{m.abajo ? <small>{m.abajo}</small> : null}</span></td>
                  <td><Quien nombre={g.creado_por_nombre} /></td>
                  <td><BotonFoto url={g.foto_url} onVer={onVerFoto} /></td>
                  <td><AccionFila r={r} g={g} onEditar={() => onEditar(g)} /></td>
                </tr>
              );
            }) : (
              <tr><td colSpan={6} className="vacio">{todo.length ? 'No hay gastos en esa semana.' : `Aún no hay gastos de ${meta.nombre.toLowerCase()} este mes. Se anotan con "Anotar gasto".`}</td></tr>
            )}
          </tbody>
        </table>
        <Paginador total={lista.length} pagina={pag} telefono={telefono} irA={setPagina} />
      </div>
    </div>
  );
}
