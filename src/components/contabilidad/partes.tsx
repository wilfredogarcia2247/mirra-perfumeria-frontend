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

/** Monto con su moneda. En Bs muestra la tasa BCV y cuánto es en $. */
export function CampoMonto({ moneda, setMoneda, monto, setMonto, tasa, setTasa, puedeTasa, etiqueta = 'Monto', placeholder, monedas }: {
  moneda: Moneda; setMoneda: (m: Moneda) => void; monto: string; setMonto: (v: string) => void;
  tasa: string; setTasa: (v: string) => void; puedeTasa: boolean; etiqueta?: string; placeholder?: string; monedas?: Moneda[];
}) {
  const v = leerNumero(monto);
  const t = leerNumero(tasa);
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
      {moneda === 'USDT' && <div className="equiv">1 USDT = $1</div>}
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
