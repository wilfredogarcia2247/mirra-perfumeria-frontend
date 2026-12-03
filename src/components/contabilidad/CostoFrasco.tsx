// "Costo por frasco" (solo Admin): tasa de pesos, precios del proveedor, envío, frascos y receta de cada tamaño.
// Al guardar, el servidor pone el costo en todas las presentaciones de ese tamaño (formulas.costo).
// Las ventas ya hechas conservan su costo; las que no tenían costo toman el nuevo. Ver backend services/costoFrasco.js.
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { getCostosFrasco, guardarCostosFrasco } from '@/integrations/api';
import { leerNumero, mensajeError, numeroTexto } from './formato';
import { Lado } from './partes';

interface Frasco { id: string; nombre: string; precio: number; de_colombia: boolean }
interface Tamano { ml: number; esencia_g: number; alcohol_ml: number; fijador_g: number; frasco: string }
interface Config {
  tasa_pesos: number; iva: number; esencia_g: number; alcohol_l: number; fijador_kg: number; sticker: number; etiqueta: number;
  envio_pesos: number; envio_usd: number; pedido_pesos: number; frascos: Frasco[]; tamanos: Tamano[];
}
interface Vista {
  config: Config; guardado: boolean; actualizado_en: string | null;
  tamanos: { ml: number; usdt: number; presentaciones: number; al_dia: number; costo_hoy_min: number | null; costo_hoy_max: number | null }[];
  otros_tamanos: { ml: number; presentaciones: number }[]; sin_tamano: number;
}

// En el formulario todo es texto (para escribir "2.701" o "21,01")
type Txt<T> = { [K in keyof T]: string };
type FrascoF = Txt<Omit<Frasco, 'de_colombia'>> & { de_colombia: boolean };
type TamanoF = Txt<Tamano>;
type DatosF = Txt<Omit<Config, 'frascos' | 'tamanos'>>;

const CAMPOS_PRECIO: { k: keyof DatosF; etiqueta: string; ayuda?: string }[] = [
  { k: 'esencia_g', etiqueta: 'Esencia: pesos por gramo', ayuda: 'Promedio de las facturas del proveedor, sin IVA.' },
  { k: 'alcohol_l', etiqueta: 'Alcohol: pesos por litro', ayuda: 'Sin IVA.' },
  { k: 'fijador_kg', etiqueta: 'Fijador: pesos por kilo', ayuda: 'Sin IVA.' },
  { k: 'sticker', etiqueta: 'Sticker de la fragancia (pesos)', ayuda: 'Sin IVA.' },
  { k: 'etiqueta', etiqueta: 'Etiqueta del frasco con logo (pesos)', ayuda: 'Se suma tal cual, sin IVA ni envío.' },
  { k: 'iva', etiqueta: 'IVA en Colombia (%)' },
];

const t = (n: number, dec = 2) => numeroTexto(n, dec);

function aFormulario(c: Config) {
  const datos = {} as DatosF;
  (Object.keys(c) as (keyof Config)[]).forEach((k) => {
    if (k !== 'frascos' && k !== 'tamanos') datos[k as keyof DatosF] = t(c[k] as number, 4);
  });
  return {
    datos,
    frascos: c.frascos.map((f) => ({ id: f.id, nombre: f.nombre, precio: t(f.precio, 4), de_colombia: f.de_colombia })),
    tamanos: c.tamanos.map((x) => ({ ml: t(x.ml), esencia_g: t(x.esencia_g, 3), alcohol_ml: t(x.alcohol_ml, 3), fijador_g: t(x.fijador_g, 3), frasco: x.frasco })),
  };
}

/** Mismo cálculo que el servidor (services/costoFrasco.js), para ver el resultado mientras se escribe. */
function calcular(d: DatosF, frascos: FrascoF[], tamanos: TamanoF[]) {
  const n = (s: string) => { const v = leerNumero(s); return Number.isFinite(v) ? v : 0; };
  const tasa = n(d.tasa_pesos);
  const pedido = n(d.pedido_pesos);
  const envioTotal = n(d.envio_pesos) + n(d.envio_usd) * tasa;
  const envio = pedido > 0 ? envioTotal / pedido : 0;
  const factor = (1 + n(d.iva) / 100) * (1 + envio);
  const filas = tamanos.map((x) => {
    const fr = frascos.find((f) => f.id === x.frasco);
    const pesos = n(x.esencia_g) * n(d.esencia_g) * factor
      + (n(x.alcohol_ml) * n(d.alcohol_l) / 1000) * factor
      + (n(x.fijador_g) * n(d.fijador_kg) / 1000) * factor
      + (fr ? n(fr.precio) * (fr.de_colombia ? factor : 1) : 0)
      + n(d.sticker) * factor + n(d.etiqueta);
    return { ml: n(x.ml), pesos, usdt: tasa > 0 ? Math.round((pesos / tasa) * 100) / 100 : 0 };
  });
  return { envio, envioTotal, filas };
}

export default function CostoFrasco({ abierto, onCerrar, onCambio }: { abierto: boolean; onCerrar: () => void; onCambio: () => void }) {
  const [vista, setVista] = useState<Vista | null>(null);
  const [datos, setDatos] = useState<DatosF | null>(null);
  const [frascos, setFrascos] = useState<FrascoF[]>([]);
  const [tamanos, setTamanos] = useState<TamanoF[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cargar = (v: Vista) => {
    const f = aFormulario(v.config);
    setVista(v); setDatos(f.datos); setFrascos(f.frascos); setTamanos(f.tamanos);
  };
  useEffect(() => {
    if (!abierto) return;
    setError('');
    getCostosFrasco().then(cargar).catch((e) => setError(mensajeError(e)));
  }, [abierto]);

  const calc = useMemo(() => (datos ? calcular(datos, frascos, tamanos) : null), [datos, frascos, tamanos]);
  const cerrar = () => { if (!guardando) onCerrar(); };
  const setDato = (k: keyof DatosF, v: string) => setDatos((d) => (d ? { ...d, [k]: v } : d));
  const setFrasco = (i: number, cambio: Partial<FrascoF>) => setFrascos((l) => l.map((f, j) => (j === i ? { ...f, ...cambio } : f)));
  const setTamano = (i: number, cambio: Partial<TamanoF>) => setTamanos((l) => l.map((x, j) => (j === i ? { ...x, ...cambio } : x)));

  const guardar = async () => {
    if (!datos) return;
    setGuardando(true);
    try {
      const n = (s: string) => leerNumero(s);
      const cuerpo = {
        ...Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, n(v)])),
        frascos: frascos.map((f) => ({ id: f.id, nombre: f.nombre, precio: n(f.precio), de_colombia: f.de_colombia })),
        tamanos: tamanos.map((x) => ({ ml: n(x.ml), esencia_g: n(x.esencia_g), alcohol_ml: n(x.alcohol_ml), fijador_g: n(x.fijador_g), frasco: x.frasco })),
      };
      const r = await guardarCostosFrasco(cuerpo);
      cargar(r.vista);
      toast.success(r.cambiadas
        ? `Listo: ${r.cambiadas.toLocaleString('es-VE')} ${r.cambiadas === 1 ? 'presentación quedó' : 'presentaciones quedaron'} con el costo nuevo`
        : 'Guardado. Los costos ya estaban al día.');
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const porMl = new Map((vista?.tamanos || []).map((x) => [x.ml, x]));

  return (
    <Lado abierto={abierto} titulo="Costo por frasco" onCerrar={cerrar}
      pie={<>
        <button type="button" className="btn sec" onClick={cerrar}>Cancelar</button>
        <button type="button" className="btn" disabled={guardando || !datos} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar y actualizar costos'}</button>
      </>}>
      {error && <p className="sub" style={{ color: 'var(--mal)' }}>{error}</p>}
      {!datos && !error && <p className="sub">Cargando…</p>}
      {datos && calc && (
        <>
          <div className="campo cfTasa">
            <label>Tasa: pesos colombianos por 1 USDT</label>
            <input inputMode="decimal" value={datos.tasa_pesos} onChange={(e) => setDato('tasa_pesos', e.target.value)} />
            <div className="ayuda">Cuando cambie, escríbela y toca "Guardar": el costo de todos los perfumes se actualiza solo.</div>
          </div>

          <div className="cfRes">
            <div className="cfResCab"><span>Tamaño</span><span>Pesos</span><span>USDT</span></div>
            {calc.filas.map((x, i) => {
              const v = porMl.get(x.ml);
              const cambia = v && v.presentaciones > 0 && Math.abs(v.usdt - x.usdt) >= 0.005 ? v.presentaciones : v ? v.presentaciones - v.al_dia : 0;
              return (
                <div className="cfResFila" key={i}>
                  <span><b>{t(x.ml)} ml</b>
                    <small>{v?.presentaciones ? `${v.presentaciones} ${v.presentaciones === 1 ? 'presentación' : 'presentaciones'}` : 'Ninguna presentación de este tamaño'}
                      {cambia > 0 ? ` · ${cambia} ${cambia === 1 ? 'cambia' : 'cambian'} al guardar` : ''}</small></span>
                  <span>{t(x.pesos, 0)}</span>
                  <span className="usdt">{x.usdt.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              );
            })}
          </div>
          {!vista?.guardado && <p className="ayuda" style={{ margin: 0 }}>Aún no se ha guardado: son los valores del análisis de las facturas. Al guardar se ponen en las fórmulas.</p>}
          {vista?.guardado && vista.actualizado_en && (
            <p className="ayuda" style={{ margin: 0 }}>Última vez guardado: {new Date(vista.actualizado_en).toLocaleString('es-VE', { dateStyle: 'medium', timeStyle: 'short' })}.</p>
          )}
          {(vista?.otros_tamanos?.length || 0) > 0 && (
            <p className="ayuda" style={{ margin: 0 }}>No están en la tabla y no se tocan: {vista!.otros_tamanos.map((o) => `${t(o.ml)} ml (${o.presentaciones})`).join(', ')}. Agrégalos abajo si quieres que tengan costo.</p>
          )}

          <details className="cfSec">
            <summary>Precios proveedor</summary>
            {CAMPOS_PRECIO.map((c) => (
              <div className="campo" key={c.k}><label>{c.etiqueta}</label>
                <input inputMode="decimal" value={datos[c.k]} onChange={(e) => setDato(c.k, e.target.value)} />
                {c.ayuda && <div className="ayuda">{c.ayuda}</div>}
              </div>
            ))}
          </details>

          <details className="cfSec">
            <summary>Envío del último pedido <span className="muted">({t(calc.envio * 100, 1)} %)</span></summary>
            <div className="campo"><label>Colombia → Maicao (pesos)</label>
              <input inputMode="decimal" value={datos.envio_pesos} onChange={(e) => setDato('envio_pesos', e.target.value)} /></div>
            <div className="campo"><label>Maicao → Maracaibo ($)</label>
              <input inputMode="decimal" value={datos.envio_usd} onChange={(e) => setDato('envio_usd', e.target.value)} />
              <div className="ayuda">Se pasa a pesos con la tasa (1 $ = 1 USDT).</div></div>
            <div className="campo"><label>Lo que costó el pedido al proveedor, con IVA (pesos)</label>
              <input inputMode="decimal" value={datos.pedido_pesos} onChange={(e) => setDato('pedido_pesos', e.target.value)} />
              <div className="ayuda">Envío total {t(calc.envioTotal, 0)} pesos = {t(calc.envio * 100, 1)} % más sobre lo del proveedor (esencia, alcohol, fijador, sticker y frascos de Colombia).</div></div>
          </details>

          <details className="cfSec">
            <summary>Frascos</summary>
            {frascos.map((f, i) => (
              <div className="cfCaja" key={f.id}>
                <div className="fila">
                  <div className="campo"><label>Nombre</label><input value={f.nombre} onChange={(e) => setFrasco(i, { nombre: e.target.value })} /></div>
                  <div className="campo"><label>Precio (pesos)</label><input inputMode="decimal" value={f.precio} onChange={(e) => setFrasco(i, { precio: e.target.value })} /></div>
                </div>
                <label className="cfCheck"><input type="checkbox" checked={f.de_colombia} onChange={(e) => setFrasco(i, { de_colombia: e.target.checked })} />
                  Viene de Colombia (se le suma IVA y envío)</label>
                {!tamanos.some((x) => x.frasco === f.id) && (
                  <button type="button" className="cfQuitar" onClick={() => setFrascos((l) => l.filter((_, j) => j !== i))}>Quitar frasco</button>
                )}
              </div>
            ))}
            <button type="button" className="btn sec peq" onClick={() => setFrascos((l) => [...l, { id: `frasco${Date.now()}`, nombre: '', precio: '', de_colombia: true }])}>+ Agregar frasco</button>
          </details>

          <details className="cfSec">
            <summary>Receta de cada tamaño</summary>
            {tamanos.map((x, i) => (
              <div className="cfCaja" key={i}>
                <div className="fila">
                  <div className="campo"><label>Tamaño (ml)</label><input inputMode="decimal" value={x.ml} onChange={(e) => setTamano(i, { ml: e.target.value })} /></div>
                  <div className="campo"><label>Frasco</label>
                    <select value={x.frasco} onChange={(e) => setTamano(i, { frasco: e.target.value })}>
                      {frascos.map((f) => <option key={f.id} value={f.id}>{f.nombre || 'Sin nombre'}</option>)}
                    </select></div>
                </div>
                <div className="fila cf3">
                  <div className="campo"><label>Esencia (g)</label><input inputMode="decimal" value={x.esencia_g} onChange={(e) => setTamano(i, { esencia_g: e.target.value })} /></div>
                  <div className="campo"><label>Alcohol (ml)</label><input inputMode="decimal" value={x.alcohol_ml} onChange={(e) => setTamano(i, { alcohol_ml: e.target.value })} /></div>
                  <div className="campo"><label>Fijador (g)</label><input inputMode="decimal" value={x.fijador_g} onChange={(e) => setTamano(i, { fijador_g: e.target.value })} /></div>
                </div>
                <button type="button" className="cfQuitar" onClick={() => setTamanos((l) => l.filter((_, j) => j !== i))}>Quitar tamaño</button>
              </div>
            ))}
            <button type="button" className="btn sec peq" onClick={() => setTamanos((l) => [...l, { ml: '', esencia_g: '', alcohol_ml: '', fijador_g: '', frasco: frascos[0]?.id || '' }])}>+ Agregar tamaño</button>
          </details>

          <p className="ayuda" style={{ margin: 0 }}>Las ventas ya hechas conservan el costo que tenían al venderse. Las que no tenían costo toman el nuevo. Los pedidos nuevos guardan el costo nuevo.</p>
        </>
      )}
    </Lado>
  );
}
