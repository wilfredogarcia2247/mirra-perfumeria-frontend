// Gastos mensuales: la lista que se copia sola cada mes. Lápiz = editar ESE gasto; "Marcar pagado" = pagarlo.
import React, { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { crearGastoMensual, editarGastoContable, editarGastoMensual, quitarGastoMensual } from '@/integrations/api';
import {
  GastoContable, Moneda, ResumenContable, bs, diaCorto, fechaParaMes, leerNumero, mensajeError, mesSiguiente,
  nombreCuenta, nombreMesSolo, numeroTexto, usd, usd2,
} from './formato';
import { BotonFoto, CampoCuenta, CampoFoto, CampoMonto, Ico, Lado, useCompraUsdt } from './partes';
import { useSueldos } from './Sueldos';

export const GRUPOS = ['Alquiler', 'Servicios', 'Redes y publicidad', 'Impuestos y tasas', 'Contador', 'Página web', 'Préstamo', 'Otros'];

type Modo = 'nuevo' | 'pagar' | 'editar';

interface Props {
  r: ResumenContable;
  onCambio: () => void;
  onVerFoto: (url: string) => void;
}

export default function GastosMensuales({ r, onCambio, onVerFoto }: Props) {
  // Sueldos semanales: su propia fila (se abre en semanas) y sus formularios
  const sueldos = useSueldos({ r, onCambio, onVerFoto });
  const filasSueldos = sueldos.filas;
  const cuentaSueldos = sueldos.cuenta;
  const lista = r.mensuales || [];
  const normales = lista.filter((g) => g.categoria !== 'prestamo');
  const prestamos = lista.filter((g) => g.categoria === 'prestamo');
  const cerrado = r.cerrado;
  const nombre = nombreMesSolo(r.mes);

  // ---------- Formulario ----------
  const [abierto, setAbierto] = useState(false);
  const [modo, setModo] = useState<Modo>('nuevo');
  const [fila, setFila] = useState<GastoContable | null>(null);
  const [nombreG, setNombreG] = useState('');
  const [grupo, setGrupo] = useState('Servicios');
  const [variable, setVariable] = useState(false);
  const [diaPago, setDiaPago] = useState('');
  const [previsto, setPrevisto] = useState('');
  const [moneda, setMoneda] = useState<Moneda>('BS');
  const [monto, setMonto] = useState('');
  const [tasa, setTasa] = useState('');
  const usdt = useCompraUsdt();
  const [fecha, setFecha] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [fotoKey, setFotoKey] = useState<string | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [aplicarLista, setAplicarLista] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cerrarForm = useCallback(() => setAbierto(false), []);

  const abrirNuevo = () => {
    setModo('nuevo'); setFila(null); setNombreG(''); setGrupo('Servicios'); setVariable(false); setDiaPago('');
    setPrevisto(''); setMoneda('BS'); setMonto(''); setTasa(numeroTexto(r.tasa, 4)); setFecha(''); setCuenta('');
    setFotoKey(null); setFotoUrl(null); setNota(''); setAplicarLista(false); setAbierto(true);
  };
  const abrirFila = (g: GastoContable, m: Modo) => {
    const esVar = g.categoria === 'variable';
    setModo(m); setFila(g); setNombreG(g.descripcion || ''); setGrupo(g.grupo || (g.categoria === 'prestamo' ? 'Préstamo' : 'Otros'));
    setVariable(esVar); setDiaPago(g.dia_pago ? String(g.dia_pago) : '');
    setPrevisto(g.previsto != null ? numeroTexto(g.previsto) : '');
    setMoneda(g.moneda);
    setMonto(m === 'pagar' && esVar ? '' : numeroTexto(g.monto));
    setTasa(numeroTexto(g.estado === 'pagado' && g.tasa ? g.tasa : r.tasa, 4));
    usdt.llenar(g.estado === 'pagado' && g.moneda === 'USDT' ? g : null, r.tasa_usdt);
    setFecha(g.estado === 'pagado' && g.fecha ? g.fecha : fechaParaMes(r.mes, r.hoy));
    setCuenta(g.cuenta || ''); setFotoKey(g.foto_key); setFotoUrl(g.foto_url || null); setNota(g.nota || '');
    setAplicarLista(false); setAbierto(true);
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const tasaN = leerNumero(tasa);
      if (modo === 'nuevo') {
        if (!nombreG.trim()) throw new Error('Escribe el nombre del gasto');
        const prev = variable ? 0 : leerNumero(previsto);
        if (!variable && !(prev > 0)) throw new Error('Escribe el monto previsto');
        await crearGastoMensual({
          nombre: nombreG.trim(), grupo, tipo: grupo === 'Préstamo' ? 'prestamo' : variable ? 'variable' : 'fijo',
          monto: prev, moneda, cuenta, dia_pago: Number(diaPago) || null, mes: r.mes,
        });
        toast.success('Gasto mensual agregado');
      } else if (fila) {
        const montoN = leerNumero(monto);
        // Un variable todavía sin pagar no necesita monto al editarlo
        const sinMonto = modo === 'editar' && fila.estado !== 'pagado' && variable && !(montoN > 0);
        if (!sinMonto && !(montoN > 0)) throw new Error(variable && modo === 'pagar' ? 'Escribe el monto real de este mes' : 'Escribe el monto');
        const datos: Record<string, unknown> = sinMonto ? { moneda, cuenta, nota } : { monto: montoN, moneda, cuenta, nota };
        if (moneda === 'BS' && tasaN > 0) datos.tasa = tasaN;
        if (modo === 'pagar' || fila.estado === 'pagado') {
          Object.assign(datos, { estado: 'pagado', fecha, foto_key: fotoKey }, moneda === 'USDT' ? usdt.datos(tasaN) : {});
        }
        if (modo === 'pagar' && aplicarLista) datos.aplicar_a_lista = true;
        if (modo === 'editar') datos.descripcion = nombreG.trim() || fila.descripcion;
        await editarGastoContable(fila.id, datos);
        // Lo de "Para los próximos meses" (solo con el lápiz)
        if (modo === 'editar' && fila.mensual_id) {
          const prev = variable ? 0 : leerNumero(previsto);
          await editarGastoMensual(fila.mensual_id, {
            nombre: nombreG.trim() || undefined, grupo,
            tipo: grupo === 'Préstamo' ? 'prestamo' : variable ? 'variable' : 'fijo',
            monto: Number.isFinite(prev) ? prev : undefined, moneda, cuenta, dia_pago: Number(diaPago) || null,
          });
        }
        toast.success(modo === 'pagar' ? 'Pago guardado' : 'Cambios guardados');
      }
      setAbierto(false);
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const quitarPago = async () => {
    if (!fila) return;
    setGuardando(true);
    try {
      await editarGastoContable(fila.id, { estado: 'pendiente', fecha: null, foto_key: null });
      toast.success('Quedó otra vez en Pendiente');
      setAbierto(false); onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardando(false); }
  };
  const quitarDeLista = async () => {
    if (!fila?.mensual_id) return;
    if (!window.confirm(`¿Quitar "${fila.descripcion}" de la lista desde ${nombre}? Los meses pasados no cambian.`)) return;
    setGuardando(true);
    try {
      await quitarGastoMensual(fila.mensual_id, r.mes);
      toast.success('Quitado de la lista');
      setAbierto(false); onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardando(false); }
  };

  // ---------- Cuentas ----------
  const pagadosN = normales.filter((g) => g.estado === 'pagado').length + (cuentaSueldos?.pagados ? 1 : 0);
  const totalN = normales.length + (cuentaSueldos ? 1 : 0);
  const previstoTot = normales.reduce((s, g) => s + (g.estado === 'pagado' ? g.monto_usd : g.monto_usd), 0) + (cuentaSueldos?.previsto || 0);
  const pagadoTot = normales.filter((g) => g.estado === 'pagado').reduce((s, g) => s + g.monto_usd, 0) + (cuentaSueldos?.pagado || 0);

  const accion = (g: GastoContable) => {
    if (cerrado) return <span className="cand" title="Mes cerrado">{Ico.candado}</span>;
    if (g.estado === 'pagado') return <span className="accFila"><button type="button" className="icob" title={`Editar ${g.descripcion}`} onClick={() => abrirFila(g, 'editar')}>{Ico.lapiz}</button></span>;
    return (
      <span className="accFila">
        <button type="button" className="btn peq" onClick={() => abrirFila(g, 'pagar')}>Marcar pagado</button>
        <button type="button" className="icob" title={`Editar ${g.descripcion}`} onClick={() => abrirFila(g, 'editar')}>{Ico.lapiz}</button>
      </span>
    );
  };
  const pagadoCelda = (g: GastoContable) => {
    if (g.estado !== 'pagado') return <span className="muted">—</span>;
    return <span className="mon">{usd2(g.monto_usd)}{g.moneda === 'BS' ? <small>{bs(g.monto)}</small> : g.moneda === 'USDT' ? <small>{numeroTexto(g.monto)} USDT{g.tasa_compra ? ` a Bs ${numeroTexto(g.tasa_compra)}` : ''}</small> : null}</span>;
  };
  const previstoCelda = (g: GastoContable) => {
    if (g.categoria === 'variable') {
      return <span className="var"><b>Variable</b>{g.mes_pasado_usd != null ? `mes pasado ${usd2(g.mes_pasado_usd)}` : 'monto del mes'}</span>;
    }
    const p = g.previsto ?? g.monto;
    return <>{g.previsto_moneda === 'BS' ? bs(p) : usd2(p)}{g.previsto_moneda === 'BS' && <div className="det">≈ {usd2(g.estado === 'pagado' ? g.monto_usd : g.monto_usd)}</div>}</>;
  };

  const tituloForm = modo === 'nuevo' ? 'Agregar gasto mensual' : `${modo === 'pagar' ? 'Pagar' : 'Editar'}: ${fila?.descripcion || ''}`;

  return (
    <div className="tarjeta panel bloque">
      <div className="cabp" style={{ marginBottom: 12 }}>
        <div><h2>Gastos mensuales de {nombre}</h2><p className="sub" style={{ margin: 0 }}>Se repiten solos cada mes. Toca el lápiz de un gasto para editarlo.</p></div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {totalN > 0 && (
            <div className="cuenta"><span><b style={{ color: 'var(--tinta)' }}>{pagadosN} de {totalN}</b> pagados</span>
              <div className="progreso"><i style={{ width: `${totalN ? (pagadosN / totalN) * 100 : 0}%` }} /></div></div>
          )}
          {!cerrado && <button type="button" className="btn sec peq" onClick={abrirNuevo}>+ Agregar gasto mensual</button>}
        </div>
      </div>
      <table className="lista">
        <thead><tr><th>Gasto</th><th>Tipo</th><th className="num">Previsto</th><th className="num">Pagado</th><th>Salió de</th><th>Estado</th><th>Factura</th><th /></tr></thead>
        <tbody className="fijos">
          {normales.length === 0 && (
            <tr><td colSpan={8} className="vacio">Aún no hay gastos mensuales. Toca <b>"+ Agregar gasto mensual"</b> para armar la lista una sola vez: desde ahí se copia sola cada mes.</td></tr>
          )}
          {normales.map((g) => (
            <tr key={g.id} className={g.estado === 'pagado' ? '' : 'pend'}>
              <td><div className="des">{g.descripcion}</div>
                <div className="det">{g.estado === 'pagado' ? `Pagado el ${diaCorto(g.fecha)}` : g.dia_pago ? `Se suele pagar cerca del ${g.dia_pago}` : 'Sin pagar'}</div></td>
              <td><span className="tipo">{g.grupo || 'Otros'}</span></td>
              <td className="num">{previstoCelda(g)}</td>
              <td className="num">{pagadoCelda(g)}</td>
              <td>{g.estado === 'pagado' ? nombreCuenta(r.cuentas, g.cuenta) : <span className="muted">—</span>}</td>
              <td>{g.estado === 'pagado' ? <span className="est ok">Pagado</span> : <span className="est pend">Pendiente</span>}</td>
              <td>{g.estado === 'pagado' ? <BotonFoto url={g.foto_url} onVer={onVerFoto} /> : null}</td>
              <td>{accion(g)}</td>
            </tr>
          ))}
          {filasSueldos}
          {prestamos.map((g) => {
            const p = r.indicadores?.prestamo;
            return (
              <tr key={g.id} className="prest">
                <td><div className="des">{g.descripcion}</div><div className="det">{p && p.total > 0 ? `${p.nombre || 'Préstamo'} · ${usd(p.saldo)} por pagar` : 'Préstamo'}</div></td>
                <td><span className="tipo">Préstamo</span></td>
                <td className="num">{usd2(g.monto_usd)}</td>
                <td className="num">{pagadoCelda(g)}</td>
                <td>{g.estado === 'pagado' ? nombreCuenta(r.cuentas, g.cuenta) : '—'}</td>
                <td>{g.estado === 'pagado' ? <span className="est ok">Abonado</span> : (p && p.abonado > 0 ? <span className="est pend">Pendiente</span> : <span className="est gris">Aún sin abonos</span>)}</td>
                <td>{g.estado === 'pagado' ? <BotonFoto url={g.foto_url} onVer={onVerFoto} /> : null}</td>
                <td>{accion(g)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pie">
        <span>Lo pagado en Bs se pasa a dólares con la <b>tasa BCV</b> del día del pago; los USDT, según a cuánto se compraron.</span>
        {totalN > 0 && <span>Previsto <b>{usd(previstoTot)}</b> · Pagado <b>{usd(pagadoTot)}</b> · Falta <b>{usd(Math.max(0, previstoTot - pagadoTot))}</b>{prestamos.length ? ' · Préstamo aparte' : ''}</span>}
      </div>

      <Lado abierto={abierto} titulo={tituloForm} onCerrar={cerrarForm}
        pie={<>
          {modo === 'editar' && fila?.estado === 'pagado' && (
            <button type="button" className="btn sec btnBorrar" style={{ marginRight: 'auto', color: 'var(--mal)', borderColor: '#e9c9c5' }} disabled={guardando} onClick={quitarPago}>Quitar pago</button>
          )}
          <button type="button" className="btn sec" onClick={cerrarForm}>Cancelar</button>
          <button type="button" className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </>}>
        {(modo === 'nuevo' || modo === 'editar') && (
          <>
            <div className="campo"><label>Nombre del gasto</label>
              <input value={nombreG} onChange={(e) => setNombreG(e.target.value)} placeholder="Ej.: Electricidad" /></div>
            <div className="campo"><label>Tipo</label>
              <div className="chips">{GRUPOS.map((x) => (
                <button type="button" key={x} className={grupo === x ? 'on' : ''} onClick={() => setGrupo(x)}>{x}</button>
              ))}</div></div>
          </>
        )}
        {modo !== 'nuevo' && fila && (
          <>
            <CampoMonto moneda={moneda} setMoneda={setMoneda} monto={monto} setMonto={setMonto} tasa={tasa} setTasa={setTasa} puedeTasa
              etiqueta={modo === 'pagar' || fila.estado === 'pagado' ? 'Monto pagado' : `Monto de ${nombre}`}
              usdt={modo === 'pagar' || fila.estado === 'pagado' ? usdt : undefined}
              placeholder={variable && modo === 'pagar' ? 'Monto real del mes' : undefined} />
            <div className="fila">
              {(modo === 'pagar' || fila.estado === 'pagado')
                ? <div className="campo"><label>Fecha del pago</label><input type="date" value={fecha} min={`${r.mes}-01`} max={`${r.mes}-31`} onChange={(e) => setFecha(e.target.value)} /></div>
                : <div />}
              <CampoCuenta cuentas={r.cuentas} moneda={moneda} valor={cuenta} setValor={setCuenta} />
            </div>
            {modo === 'pagar' && !variable && grupo !== 'Préstamo' && (
              <label className="check"><input type="checkbox" checked={aplicarLista} onChange={(e) => setAplicarLista(e.target.checked)} />
                <span>Usar este monto también en los próximos meses<small>Si el monto cambió (por ejemplo, subió el alquiler).</small></span></label>
            )}
            {(modo === 'pagar' || fila.estado === 'pagado') && (
              <CampoFoto fotoKey={fotoKey} fotoUrl={fotoUrl} onCambio={(k, u) => { setFotoKey(k); setFotoUrl(u); }} />
            )}
            <div className="campo"><label>Nota <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></label>
              <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: factura N.º 0045" /></div>
          </>
        )}
        {(modo === 'nuevo' || modo === 'editar') && (
          <div className="prox">
            <b>{modo === 'nuevo' ? 'Cada mes' : 'Para los próximos meses'}</b>
            {modo === 'nuevo' && (
              <div style={{ marginTop: 10 }}>
                <CampoMonto moneda={moneda} setMoneda={setMoneda} monto={previsto} setMonto={setPrevisto} tasa={tasa} setTasa={setTasa} puedeTasa
                  etiqueta={variable ? 'Monto previsto (opcional)' : 'Monto previsto'} />
                <div style={{ marginTop: 10 }}><CampoCuenta cuentas={r.cuentas} moneda={moneda} valor={cuenta} setValor={setCuenta} etiqueta="Se paga desde" /></div>
              </div>
            )}
            <div className="fila" style={{ marginTop: 10 }}>
              {modo === 'editar' && (
                <div className="campo"><label>Monto previsto</label><input inputMode="decimal" value={previsto} disabled={variable} onChange={(e) => setPrevisto(e.target.value)} placeholder={variable ? 'Variable' : '0,00'} /></div>
              )}
              <div className="campo"><label>Se paga cerca del día</label><input inputMode="numeric" value={diaPago} onChange={(e) => setDiaPago(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Ej.: 5" /></div>
            </div>
            {grupo !== 'Préstamo' && (
              <label className="check" style={{ marginTop: 10, background: 'transparent' }}>
                <input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} />
                <span>Monto variable<small>Cambia cada mes (como el IVA). Se escribe el monto real al pagarlo.</small></span></label>
            )}
            <div className="ayuda">{modo === 'nuevo'
              ? `Aparece desde ${nombre} y se copia solo cada mes en "Pendiente".`
              : `Los cambios aplican desde ${nombreMesSolo(mesSiguiente(r.mes))}. Los meses pasados no cambian.`}</div>
            {modo === 'editar' && fila?.mensual_id && (
              <button type="button" className="quitar" onClick={quitarDeLista} disabled={guardando}>Quitar de la lista desde {nombre}</button>
            )}
          </div>
        )}
      </Lado>
      {sueldos.formularios}
    </div>
  );
}
