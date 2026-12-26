// Piezas comunes de la pantalla Contabilidad: iconos, formulario lateral, monto con moneda, cuenta y foto.
import React, { useEffect, useRef, useState } from 'react';
import { subirFotoContable } from '@/integrations/api';
import { Cuenta, Moneda, leerNumero, mensajeError, numeroTexto, usd2 } from './formato';

export const Ico = {
  mas: <svg className="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>,
  lapiz: <svg className="ico" viewBox="0 0 24 24" style={{ width: 16, height: 16 }}><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg>,
  candado: <svg className="ico" viewBox="0 0 24 24" style={{ width: 16, height: 16 }}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>,
  camara: <svg className="ico" viewBox="0 0 24 24" style={{ width: 15, height: 15 }}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>,
  cerrar: <svg className="ico" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg>,
};

/** Formulario que entra por la derecha (en teléfono ocupa toda la pantalla). */
export function Lado({ abierto, titulo, onCerrar, children, pie }: {
  abierto: boolean; titulo: string; onCerrar: () => void; children: React.ReactNode; pie: React.ReactNode;
}) {
  useEffect(() => {
    if (!abierto) return undefined;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [abierto, onCerrar]);
  return (
    <>
      <div className={`velo${abierto ? ' ver' : ''}`} onClick={onCerrar} />
      <aside className={`lado${abierto ? ' ver' : ''}`} aria-label={titulo} aria-hidden={!abierto}>
        <header>
          <h3>{titulo}</h3>
          <button type="button" className="icob" onClick={onCerrar} aria-label="Cerrar">{Ico.cerrar}</button>
        </header>
        <div className="cuerpo">{abierto ? children : null}</div>
        <footer>{pie}</footer>
      </aside>
    </>
  );
}

/** Ventana centrada (confirmar, ver foto). */
export function Caja({ abierta, onCerrar, children }: { abierta: boolean; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div className={`vista${abierta ? ' ver' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      {abierta ? children : null}
    </div>
  );
}

const ETIQUETA_MONEDA: Record<Moneda, string> = { USD: '$', BS: 'Bs', USDT: 'USDT' };

/**
 * A cuánto se compraron los USDT de un pago. "propios" = no se compraron (los pagó un cliente): 1 USDT = $1.
 * Costo real en $ = USDT × tasa de compra ÷ tasa BCV (el servidor hace la misma cuenta).
 */
export function useCompraUsdt() {
  const [compra, setCompra] = useState('');
  const [propios, setPropios] = useState(false);
  return {
    compra, setCompra, propios, setPropios,
    /** Al abrir: con lo que tiene el registro (si ya era en USDT) o proponiendo la última tasa usada */
    llenar: (registro: { tasa_compra?: number | null } | null, ultima?: number | null) => {
      setCompra(numeroTexto(registro?.tasa_compra || ultima || null, 4));
      setPropios(!!registro && !registro.tasa_compra);
    },
    /** Lo que se manda al servidor; avisa si falta la tasa */
    datos: (tasaBcv: number, puedeTasa = true): Record<string, unknown> => {
      if (propios) return { tasa_compra: null };
      const t = leerNumero(compra);
      if (!(t > 0)) throw new Error('Escribe a cuántos Bs compraste cada USDT, o marca "No los compré"');
      return puedeTasa && tasaBcv > 0 ? { tasa_compra: t, tasa: tasaBcv } : { tasa_compra: t };
    },
  };
}

/** Monto con su moneda. En Bs muestra la tasa BCV y cuánto es en $; en USDT pide a cuánto se compraron (si se pasa usdt). */
export function CampoMonto({ moneda, setMoneda, monto, setMonto, tasa, setTasa, puedeTasa, etiqueta = 'Monto', placeholder, monedas, usdt }: {
  moneda: Moneda; setMoneda: (m: Moneda) => void; monto: string; setMonto: (v: string) => void;
  tasa: string; setTasa: (v: string) => void; puedeTasa: boolean; etiqueta?: string; placeholder?: string; monedas?: Moneda[];
  usdt?: ReturnType<typeof useCompraUsdt>;
}) {
  const v = leerNumero(monto);
  const t = leerNumero(tasa);
  const compra = usdt ? leerNumero(usdt.compra) : NaN;
  return (
    <div className="campo">
      <label>{etiqueta}</label>
      <div className="moneda">
        <div className="seg">
          {(monedas || (['USD', 'BS', 'USDT'] as Moneda[])).map((m) => (
            <button type="button" key={m} className={moneda === m ? 'on' : ''} onClick={() => setMoneda(m)}>{ETIQUETA_MONEDA[m]}</button>
          ))}
        </div>
        <input inputMode="decimal" placeholder={placeholder || '0,00'} value={monto} onChange={(e) => setMonto(e.target.value)} />
      </div>
      {moneda === 'BS' && (
        <div className="equiv">
          Tasa BCV{' '}
          {puedeTasa
            ? <input inputMode="decimal" value={tasa} onChange={(e) => setTasa(e.target.value)} aria-label="Tasa BCV" />
            : <b>{tasa}</b>}
          {' '}→ <b>{Number.isFinite(v) && t > 0 ? usd2(v / t) : '$0'}</b>
        </div>
      )}
      {moneda === 'USDT' && !usdt && <div className="equiv">1 USDT = $1</div>}
      {moneda === 'USDT' && usdt && (
        <div className="usdt">
          {!usdt.propios && (
            <>
              <label htmlFor="tasa-compra-usdt">¿A cuántos Bs compraste cada USDT?</label>
              <input id="tasa-compra-usdt" inputMode="decimal" placeholder="Bs por USDT" value={usdt.compra} onChange={(e) => usdt.setCompra(e.target.value)} />
              <div className="equiv">
                Tasa BCV{' '}
                {puedeTasa
                  ? <input inputMode="decimal" value={tasa} onChange={(e) => setTasa(e.target.value)} aria-label="Tasa BCV" />
                  : <b>{tasa}</b>}
                {' '}→ te costó <b>{v > 0 && t > 0 && compra > 0 ? usd2((v * compra) / t) : '$0'}</b>
              </div>
            </>
          )}
          <label className="check">
            <input type="checkbox" checked={usdt.propios} onChange={(e) => usdt.setPropios(e.target.checked)} />
            <span>No los compré<small>Me los pagó un cliente: 1 USDT = $1{usdt.propios && v > 0 ? ` → ${usd2(v)}` : ''}</small></span>
          </label>
        </div>
      )}
    </div>
  );
}

/** Cuenta de donde salió el dinero, solo las de la moneda elegida. */
export function CampoCuenta({ cuentas, moneda, valor, setValor, etiqueta = 'Salió de' }: {
  cuentas: Cuenta[]; moneda: Moneda; valor: string; setValor: (v: string) => void; etiqueta?: string;
}) {
  const lista = cuentas.filter((c) => c.moneda === moneda);
  useEffect(() => {
    if (!lista.some((c) => c.id === valor)) setValor(lista[0]?.id || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moneda]);
  return (
    <div className="campo">
      <label>{etiqueta}</label>
      <select value={valor} onChange={(e) => setValor(e.target.value)}>
        {lista.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </select>
    </div>
  );
}

/** Foto de la factura o recibo: en el teléfono abre la cámara. Se sube al elegirla. */
export function CampoFoto({ fotoKey, fotoUrl, onCambio }: {
  fotoKey: string | null; fotoUrl: string | null; onCambio: (key: string | null, url: string | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  const elegir = async (archivo?: File) => {
    if (!archivo) return;
    setError('');
    setSubiendo(true);
    try {
      const r = await subirFotoContable(archivo);
      onCambio(r.key, r.url);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setSubiendo(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <div className="campo">
      <label>Foto de la factura o recibo <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></label>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => elegir(e.target.files?.[0])} />
      {fotoKey ? (
        <div className="fotoPrev">
          {fotoUrl ? <img src={fotoUrl} alt="Factura" /> : null}
          <span>Foto guardada</span>
          <button type="button" className="foto" onClick={() => ref.current?.click()}>Cambiar</button>
          <button type="button" className="icob" title="Quitar foto" onClick={() => onCambio(null, null)}>{Ico.cerrar}</button>
        </div>
      ) : (
        <div className="subir" role="button" tabIndex={0} onClick={() => ref.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter') ref.current?.click(); }}>
          <svg className="ico" viewBox="0 0 24 24" style={{ width: 26, height: 26, color: 'var(--dorado)' }}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          <b>{subiendo ? 'Subiendo foto…' : 'Tomar foto o subir archivo'}</b>
          <small>JPG o PNG · en el teléfono abre la cámara</small>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** Botón "Ver" de la foto de una fila, abre la foto grande. */
export function BotonFoto({ url, onVer }: { url?: string | null; onVer: (url: string) => void }) {
  if (!url) return <span className="sinfoto">Sin foto</span>;
  return <button type="button" className="foto" onClick={() => onVer(url)}>{Ico.camara}Ver</button>;
}

export const tasaTexto = (n: number) => numeroTexto(n, 4);

/** ¿Pantalla de teléfono o tablet de pie? (ahí las listas usan "Ver más" en vez de páginas) */
export function useEsTelefono(): boolean {
  const consulta = '(max-width:1023px)';
  const [es, setEs] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const cambio = () => setEs(mq.matches);
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, []);
  return es;
}

export const POR_PAGINA = 15;

/** Lo que se ve de una lista: en teléfono acumula ("Ver 15 más"); en PC, página por página. */
export function recortar<T>(lista: T[], pagina: number, telefono: boolean): T[] {
  return telefono ? lista.slice(0, pagina * POR_PAGINA) : lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
}

export function Paginador({ total, pagina, telefono, irA }: { total: number; pagina: number; telefono: boolean; irA: (p: number) => void }) {
  if (!total) return null;
  if (telefono) {
    const vistos = Math.min(pagina * POR_PAGINA, total);
    const quedan = total - vistos;
    return (
      <div className="pag"><span>Mostrando {vistos} de {total}</span>
        {quedan > 0 && <button type="button" className="mas15" onClick={() => irA(pagina + 1)}>Ver {Math.min(POR_PAGINA, quedan)} más</button>}
      </div>
    );
  }
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const desde = total ? (pagina - 1) * POR_PAGINA + 1 : 0;
  const hasta = Math.min(pagina * POR_PAGINA, total);
  return (
    <div className="pag"><span>Mostrando {desde}-{hasta} de {total}</span>
      {paginas > 1 && (
        <span className="nums">
          <button type="button" disabled={pagina === 1} onClick={() => irA(pagina - 1)}>‹ Anterior</button>
          {Array.from({ length: paginas }, (_, i) => i + 1).map((k) => (
            <button type="button" key={k} className={k === pagina ? 'on' : ''} onClick={() => irA(k)}>{k}</button>
          ))}
          <button type="button" disabled={pagina === paginas} onClick={() => irA(pagina + 1)}>Siguiente ›</button>
        </span>
      )}
    </div>
  );
}
