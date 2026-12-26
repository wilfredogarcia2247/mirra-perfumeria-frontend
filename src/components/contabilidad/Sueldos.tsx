// Sueldos semanales dentro de "Gastos mensuales": una fila resumen ("Sueldos · semanal") que se abre en
// semanas trabajadas con un pago por empleado. Cada pago cuenta en el mes de la SEMANA TRABAJADA
// (si cae entre dos meses, el que tiene más días; se puede cambiar). Lápiz = editar empleados.
import React, { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { borrarSueldoContable, crearEmpleadoContable, editarEmpleadoContable, pagarSueldoContable } from '@/integrations/api';
import {
  Empleado, FilaSueldo, Moneda, ResumenContable, bs, diaCorto, leerNumero, mensajeError, nombreCuenta,
  nombreMesSolo, numeroTexto, usd2,
} from './formato';
import { BotonFoto, CampoCuenta, CampoFoto, CampoMonto, Ico, Lado, useCompraUsdt } from './partes';

// ---------- Fechas (AAAA-MM-DD, sin horas) ----------
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function sumarDias(f: string, n: number): string {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Mes con más días de la semana (el de su jueves) */
const mesDeSemana = (lunes: string) => sumarDias(lunes, 3).slice(0, 7);
/** "02-08 nov" o "30 nov-06 dic" */
export function etiquetaSemana(lunes: string): string {
  const fin = sumarDias(lunes, 6);
  const [, m1, d1] = lunes.split('-').map(Number);
  const [, m2, d2] = fin.split('-').map(Number);
  const dd = (n: number) => String(n).padStart(2, '0');
  return m1 === m2 ? `${dd(d1)}-${dd(d2)} ${MESES_CORTOS[m2 - 1]}` : `${dd(d1)} ${MESES_CORTOS[m1 - 1]}-${dd(d2)} ${MESES_CORTOS[m2 - 1]}`;
}
/** Días de la semana que caen en cada mes: { '2026-11': 1, '2026-12': 6 } */
function diasPorMes(lunes: string): Record<string, number> {
  const r: Record<string, number> = {};
  for (let i = 0; i < 7; i += 1) { const m = sumarDias(lunes, i).slice(0, 7); r[m] = (r[m] || 0) + 1; }
  return r;
}
function textoCuenta(lunes: string, mes: string): string {
  const d = diasPorMes(lunes);
  const meses = Object.keys(d);
  if (meses.length < 2) return '';
  const elegido = d[mes] || 0;
  return ` (${elegido} de 7 días son de ${nombreMesSolo(mes)})`;
}

const dinero = (n: number) => Math.round(n * 100) / 100;

interface Opciones { r: ResumenContable; onCambio: () => void; onVerFoto: (url: string) => void }

/** Filas de sueldos para la tabla de gastos mensuales, cuentas para el progreso y sus formularios. */
export function useSueldos({ r, onCambio, onVerFoto }: Opciones) {
  const datos = r.sueldos || { semanas: [], empleados: [], filas: [] };
  const cerrado = r.cerrado;
  const nombre = nombreMesSolo(r.mes);
  const activos = datos.empleados.filter((e) => e.activo);
  const semanalTotal = activos.reduce((s, e) => s + e.sueldo_semanal, 0);
  const filas = datos.filas;
  const pagadas = filas.filter((f) => f.estado === 'pagado');
  const montoPagado = dinero(pagadas.reduce((s, f) => s + f.monto_usd, 0));
  const previsto = dinero(filas.reduce((s, f) => s + f.monto_usd, 0));
  const completo = filas.length > 0 && pagadas.length === filas.length;
  const enCurso = r.hoy.slice(0, 7) === r.mes;
  const [abiertas, setAbiertas] = useState<boolean>(enCurso);

  // ---------- Formulario: pagar o editar un pago ----------
  const [pago, setPago] = useState<FilaSueldo | null>(null);
  const [empleadoId, setEmpleadoId] = useState(0);
  const [lunes, setLunes] = useState('');
  const [mesCuenta, setMesCuenta] = useState('');
  const [moneda, setMoneda] = useState<Moneda>('BS');
  const [monto, setMonto] = useState('');
  const [tasa, setTasa] = useState('');
  const usdt = useCompraUsdt();
  const [fecha, setFecha] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [fotoKey, setFotoKey] = useState<string | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  const empleadoDe = (id: number): Empleado | undefined => datos.empleados.find((e) => e.id === id);

  const montoInicial = (usdN: number, mon: Moneda, t: number) => numeroTexto(mon === 'BS' ? dinero(usdN * t) : usdN);

  // Al cambiar de moneda, el monto propuesto pasa a la nueva (si se escribió otro a mano, se respeta)
  const cambiarMoneda = (m: Moneda) => {
    const base = pago?.estado === 'pagado' ? pago.monto_usd : (empleadoDe(empleadoId)?.sueldo_semanal ?? 0);
    const t = leerNumero(tasa) || r.tasa;
    if (base > 0 && monto === montoInicial(base, moneda, t)) setMonto(montoInicial(base, m, t));
    setMoneda(m);
  };

  const abrirPago = (f: FilaSueldo) => {
    const emp = empleadoDe(f.empleado_id);
    const pagada = f.estado === 'pagado';
    const t = pagada && f.tasa ? f.tasa : r.tasa;
    const mon: Moneda = pagada ? (f.monto_bs != null ? 'BS' : f.monto_usdt != null ? 'USDT' : 'USD') : 'BS';
    usdt.llenar(mon === 'USDT' ? f : null, r.tasa_usdt);
    setPago(f); setEmpleadoId(f.empleado_id); setLunes(f.semana_inicio); setMesCuenta(f.mes || mesDeSemana(f.semana_inicio));
    setMoneda(mon); setTasa(numeroTexto(t, 4));
    setMonto(pagada && f.monto_bs != null ? numeroTexto(f.monto_bs) : pagada && f.monto_usdt != null ? numeroTexto(f.monto_usdt) : montoInicial(pagada ? f.monto_usd : (emp?.sueldo_semanal ?? f.monto_usd), mon, t));
    // Se paga el fin de semana: por defecto el sábado de esa semana, o hoy si aún no llega
    const sabado = sumarDias(f.semana_inicio, 5);
    setFecha(pagada && f.fecha_pago ? f.fecha_pago : (r.hoy < sabado ? r.hoy : sabado));
    setCuenta(f.cuenta || emp?.cuenta || 'bancamiga');
    setFotoKey(f.foto_key || null); setFotoUrl(f.foto_url || null); setNota(f.nota || '');
  };
  const cerrarPago = useCallback(() => { if (!guardando) setPago(null); }, [guardando]);

  // Semanas que se pueden elegir: las del mes, más la anterior y la siguiente
  const lunesMes = datos.semanas.map((s) => s.inicio);
  const opcionesSemana = lunesMes.length
    ? [sumarDias(lunesMes[0], -7), ...lunesMes, sumarDias(lunesMes[lunesMes.length - 1], 7)]
    : [];
  if (lunes && !opcionesSemana.includes(lunes)) opcionesSemana.push(lunes);
  opcionesSemana.sort();
  const mesesSemana = lunes ? Object.keys(diasPorMes(lunes)) : [];

  const cambiarSemana = (l: string) => { setLunes(l); setMesCuenta(mesDeSemana(l)); };
  const cambiarEmpleado = (id: number) => {
    setEmpleadoId(id);
    const emp = empleadoDe(id);
    if (emp && pago?.estado !== 'pagado') setMonto(montoInicial(emp.sueldo_semanal, moneda, leerNumero(tasa) || r.tasa));
  };

  const guardarPago = async () => {
    if (!pago) return;
    setGuardando(true);
    try {
      const m = leerNumero(monto);
      if (!(m > 0)) throw new Error('Escribe el monto');
      const t = leerNumero(tasa);
      if (moneda === 'BS' && !(t > 0)) throw new Error('Escribe la tasa BCV');
      const montoUsd = moneda === 'BS' ? dinero(m / t) : dinero(m);
      // ¿Ya hay otro pago de ese empleado en esa semana?
      const choca = filas.find((f) => f.estado === 'pagado' && f.empleado_id === empleadoId && f.semana_inicio === lunes && f.id !== pago.id);
      if (choca) throw new Error(`Esa semana de ${choca.empleado} ya está pagada. Edita ese pago.`);
      const datosPago: Record<string, unknown> = {
        empleado_id: empleadoId, semana_inicio: lunes, mes: mesCuenta, ...(moneda === 'USDT' ? { monto_usdt: montoUsd, ...usdt.datos(t) } : { monto_usd: montoUsd }),
        cuenta, fecha_pago: fecha, foto_key: fotoKey, nota: nota.trim() || null,
      };
      if (moneda === 'BS') datosPago.tasa = t;
      const res = await pagarSueldoContable(datosPago);
      // Si al corregir se cambió de empleado o de semana, el pago viejo se quita
      if (pago.id && (pago.empleado_id !== empleadoId || pago.semana_inicio !== lunes)) await borrarSueldoContable(pago.id);
      const mesFinal = (res && res.mes) || mesCuenta;
      toast.success(mesFinal !== r.mes ? `Pago guardado: cuenta en ${nombreMesSolo(mesFinal)}` : 'Pago guardado');
      setPago(null);
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  const quitarPago = async () => {
    if (!pago?.id) return;
    if (!window.confirm('¿Quitar este pago? La semana vuelve a quedar en Pendiente.')) return;
    setGuardando(true);
    try {
      await borrarSueldoContable(pago.id);
      toast.success('Quedó otra vez en Pendiente');
      setPago(null); onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardando(false); }
  };

  // ---------- Formulario: empleados (lápiz de la fila Sueldos) ----------
  type FilaEmp = { id: number | null; nombre: string; sueldo: string; desde: string; quitar: boolean };
  const [emps, setEmps] = useState<FilaEmp[] | null>(null);
  // Desde cuándo trabaja un empleado nuevo: la semana actual si es este mes; si no, la primera del mes
  const desdeNuevo = enCurso ? sumarDias(r.hoy, -((new Date(`${r.hoy}T00:00:00Z`).getUTCDay() + 6) % 7)) : (lunesMes[0] || `${r.mes}-01`);
  const abrirEmpleados = () => {
    setEmps(activos.map((e) => ({ id: e.id, nombre: e.nombre, sueldo: numeroTexto(e.sueldo_semanal), desde: e.desde || '', quitar: false })));
  };
  const cerrarEmpleados = useCallback(() => { if (!guardando) setEmps(null); }, [guardando]);
  const cambiarEmp = (i: number, cambio: Partial<FilaEmp>) => setEmps((l) => (l ? l.map((x, k) => (k === i ? { ...x, ...cambio } : x)) : l));
  const guardarEmpleados = async () => {
    if (!emps) return;
    setGuardando(true);
    try {
      const vivos = emps.filter((x) => !x.quitar && (x.id || x.nombre.trim() || x.sueldo.trim()));
      for (const x of vivos) {
        if (!x.nombre.trim()) throw new Error('Falta el nombre de un empleado');
        if (!(leerNumero(x.sueldo) > 0)) throw new Error(`Escribe el sueldo semanal de ${x.nombre.trim()}`);
      }
      for (const x of emps) {
        if (x.id && x.quitar) { await editarEmpleadoContable(x.id, { activo: false }); continue; }
        if (x.quitar) continue;
        if (!x.id && !x.nombre.trim()) continue;
        const sueldo = leerNumero(x.sueldo);
        if (x.id) {
          const antes = datos.empleados.find((e) => e.id === x.id);
          if (antes && (antes.nombre !== x.nombre.trim() || antes.sueldo_semanal !== sueldo)) {
            await editarEmpleadoContable(x.id, { nombre: x.nombre.trim(), sueldo_semanal: sueldo });
          }
        } else {
          await crearEmpleadoContable({ nombre: x.nombre.trim(), sueldo_semanal: sueldo, cuenta: 'bancamiga', desde: x.desde || desdeNuevo });
        }
      }
      toast.success('Empleados guardados');
      setEmps(null);
      onCambio();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  };

  // ---------- Filas de la tabla ----------
  const cuentasUsadas = Array.from(new Set(pagadas.map((f) => f.cuenta).filter(Boolean)));
  const salioDe = cuentasUsadas.length === 0 ? '—' : cuentasUsadas.length === 1 ? nombreCuenta(r.cuentas, cuentasUsadas[0]) : 'Varias';
  const faltan = filas.length - pagadas.length;
  const nSemanas = datos.semanas.length;

  const resumen = (
    <tr key="sueldos" className={`sueldo${completo || filas.length === 0 ? '' : ' pend'}`}>
      <td><div className="des">Sueldos · semanal</div>
        <div className="det">{activos.length ? `${activos.length} ${activos.length === 1 ? 'empleado' : 'empleados'} · ` : 'Aún sin empleados · '}{nSemanas} semanas trabajadas
          {nSemanas === 5 && <> <span className="auto" style={{ background: 'var(--pend-f)', color: 'var(--pend)' }}>5 SEMANAS</span></>}</div>
        {filas.length > 0 && (
          <button type="button" className="foto abrir" style={{ marginTop: 6, whiteSpace: 'nowrap' }} onClick={() => setAbiertas((v) => !v)}>
            {abiertas ? 'Ocultar semanas ▴' : 'Ver semanas ▾'}</button>
        )}</td>
      <td><span className="tipo">Sueldos</span></td>
      <td className="num">{usd2(previsto)}{semanalTotal > 0 && <div className="det">{nSemanas} × {usd2(semanalTotal)}</div>}</td>
      <td className="num">{pagadas.length
        ? <span className="mon">{usd2(montoPagado)}<small>{pagadas.length} de {filas.length} pagos</small></span>
        : <><span className="muted">—</span><div className="det">0 de {filas.length} pagos</div></>}</td>
      <td>{salioDe}</td>
      <td>{filas.length === 0 ? <span className="est gris">Sin empleados</span>
        : completo ? <span className="est ok">Pagado</span>
          : <span className="est pend">{pagadas.length ? (faltan === 1 ? 'Falta 1 pago' : `Faltan ${faltan} pagos`) : 'Pendiente'}</span>}</td>
      <td />
      <td>{cerrado
        ? <span className="cand" title="Mes cerrado">{Ico.candado}</span>
        : <span className="accFila"><button type="button" className="icob" title="Editar empleados y sueldos" onClick={abrirEmpleados}>{Ico.lapiz}</button></span>}</td>
    </tr>
  );

  const detalle: React.ReactNode[] = [];
  if (abiertas) {
    const porSemana = new Map<string, FilaSueldo[]>();
    filas.forEach((f) => porSemana.set(f.semana_inicio, [...(porSemana.get(f.semana_inicio) || []), f]));
    Array.from(porSemana.keys()).sort().forEach((l) => {
      const otroMes = mesDeSemana(l) !== r.mes;
      const parte = textoCuenta(l, r.mes);
      detalle.push(
        <tr key={`s${l}`} className="sem"><td colSpan={8}>Semana trabajada {etiquetaSemana(l)} · se paga el fin de semana
          {(parte || otroMes) ? ` · cuenta en ${nombre}${parte}` : ''}</td></tr>,
      );
      (porSemana.get(l) || []).forEach((f) => {
        const pagada = f.estado === 'pagado';
        detalle.push(
          <tr key={`e${f.empleado_id}-${l}`} className={`emp${pagada ? '' : ' pend'}`}>
            <td><div className="des">{f.empleado}</div><div className="det">{pagada ? `Pagado el ${diaCorto(f.fecha_pago)}` : 'Sin pagar'}</div></td>
            <td />
            <td className="num">{usd2(f.monto_usd)}</td>
            <td className="num">{pagada
              ? <span className="mon">{usd2(f.monto_usd)}{f.monto_bs != null && <small>{bs(f.monto_bs)}</small>}{f.monto_usdt != null && <small>{numeroTexto(f.monto_usdt)} USDT{f.tasa_compra ? ` a Bs ${numeroTexto(f.tasa_compra)}` : ''}</small>}</span>
              : <span className="muted">—</span>}</td>
            <td>{pagada ? nombreCuenta(r.cuentas, f.cuenta) : '—'}</td>
            <td>{pagada ? <span className="est ok">Pagado</span> : <span className="est pend">Pendiente</span>}</td>
            <td>{pagada ? <BotonFoto url={f.foto_url} onVer={onVerFoto} /> : null}</td>
            <td>{cerrado
              ? <span className="cand" title="Mes cerrado">{Ico.candado}</span>
              : pagada
                ? <span className="accFila"><button type="button" className="icob" title={`Editar pago de ${f.empleado}`} onClick={() => abrirPago(f)}>{Ico.lapiz}</button></span>
                : <span className="accFila"><button type="button" className="btn peq" onClick={() => abrirPago(f)}>Marcar pagado</button></span>}</td>
          </tr>,
        );
      });
    });
  }

  const empSel = empleadoDe(empleadoId);
  const editandoPago = pago?.estado === 'pagado';

  const formularios = (
    <>
      <Lado abierto={!!pago} titulo={`${editandoPago ? 'Editar pago' : 'Pagar sueldo'}: ${empSel?.nombre || pago?.empleado || ''}`} onCerrar={cerrarPago}
        pie={<>
          {editandoPago && <button type="button" className="btn sec btnBorrar" style={{ marginRight: 'auto', color: 'var(--mal)', borderColor: '#e9c9c5' }} disabled={guardando} onClick={quitarPago}>Quitar pago</button>}
          <button type="button" className="btn sec" onClick={cerrarPago}>Cancelar</button>
          <button type="button" className="btn" disabled={guardando} onClick={guardarPago}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </>}>
        <div className="fila">
          <div className="campo"><label>Empleado</label>
            <select value={empleadoId} onChange={(e) => cambiarEmpleado(Number(e.target.value))}>
              {datos.empleados.filter((e) => e.activo || e.id === empleadoId).map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select></div>
          <div className="campo"><label>Semana trabajada</label>
            <select value={lunes} onChange={(e) => cambiarSemana(e.target.value)}>
              {opcionesSemana.map((l) => <option key={l} value={l}>{etiquetaSemana(l)}</option>)}
            </select></div>
        </div>
        {mesesSemana.length > 1 ? (
          <div className="campo" style={{ marginTop: -6 }}><label>Este pago cuenta en</label>
            <div className="chips">{mesesSemana.map((m) => (
              <button type="button" key={m} className={mesCuenta === m ? 'on' : ''} onClick={() => setMesCuenta(m)}>
                {nombreMesSolo(m)} ({diasPorMes(lunes)[m]} {diasPorMes(lunes)[m] === 1 ? 'día' : 'días'})</button>
            ))}</div>
            <div className="ayuda">La semana cae entre dos meses: va al que tiene más días trabajados. Puedes cambiarlo.</div>
          </div>
        ) : (
          <div className="cuentaMes" style={{ marginTop: -6, marginBottom: 12 }}>✓ Este pago cuenta en {nombreMesSolo(mesCuenta || r.mes)}.</div>
        )}
        <CampoMonto moneda={moneda} setMoneda={cambiarMoneda} monto={monto} setMonto={setMonto} tasa={tasa} setTasa={setTasa} puedeTasa
          monedas={['BS', 'USD', 'USDT']} usdt={usdt} etiqueta="Monto pagado" />
        {empSel && <div className="equiv" style={{ marginTop: -8 }}>Sueldo semanal: <b>{usd2(empSel.sueldo_semanal)}</b> → se paga en Bs a tasa BCV</div>}
        <div className="fila">
          <div className="campo"><label>Día en que se pagó</label><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></div>
          <CampoCuenta cuentas={r.cuentas} moneda={moneda} valor={cuenta} setValor={setCuenta} />
        </div>
        <CampoFoto fotoKey={fotoKey} fotoUrl={fotoUrl} onCambio={(k, u) => { setFotoKey(k); setFotoUrl(u); }} />
        <div className="campo"><label>Nota <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></label>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: pago móvil ref. 1234" /></div>
      </Lado>

      <Lado abierto={!!emps} titulo="Editar: Sueldos (semanal)" onCerrar={cerrarEmpleados}
        pie={<>
          <button type="button" className="btn sec" onClick={cerrarEmpleados}>Cancelar</button>
          <button type="button" className="btn" disabled={guardando} onClick={guardarEmpleados}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </>}>
        <div className="prox">
          <b>Empleados</b>
          <div className="ayuda" style={{ marginTop: 6 }}>Sueldo semanal de cada empleado, en $. Se paga en Bs a tasa BCV, sábado o domingo.</div>
          <div className="emps">
            {(emps || []).map((x, i) => (x.quitar ? null : (
              <React.Fragment key={x.id ?? `n${i}`}>
                <div className="e">
                  <input value={x.nombre} placeholder="Nombre" aria-label="Nombre" onChange={(e) => cambiarEmp(i, { nombre: e.target.value })} />
                  <input value={x.sueldo} placeholder="$ semanal" inputMode="decimal" aria-label="Sueldo semanal en $" onChange={(e) => cambiarEmp(i, { sueldo: e.target.value })} />
                  <button type="button" className="icob" title="Quitar empleado" onClick={() => {
                    if (x.id && !window.confirm(`¿Quitar a ${x.nombre}? Sus pagos ya hechos se conservan; dejan de salir sus semanas pendientes.`)) return;
                    cambiarEmp(i, { quitar: true });
                  }}>✕</button>
                </div>
                {!x.id && (
                  <div className="ayuda" style={{ marginTop: -2 }}>Empezó a trabajar la semana del{' '}
                    <input type="date" value={x.desde} onChange={(e) => cambiarEmp(i, { desde: e.target.value })}
                      style={{ height: 30, border: '1px solid #d9cebe', borderRadius: 8, padding: '0 6px', font: '12.5px Montserrat,sans-serif' }} /></div>
                )}
              </React.Fragment>
            )))}
            {(emps || []).every((x) => x.quitar) && <div className="ayuda">No hay empleados. Agrega uno.</div>}
          </div>
          <button type="button" className="mas" style={{ marginTop: 8, width: '100%' }}
            onClick={() => setEmps((l) => [...(l || []), { id: null, nombre: '', sueldo: '', desde: desdeNuevo, quitar: false }])}>+ Agregar empleado</button>
          <div className="ayuda">El sueldo nuevo se usa en las semanas que aún no se han pagado. Los pagos ya hechos no cambian.</div>
        </div>
      </Lado>
    </>
  );

  return {
    filas: <>{resumen}{detalle}</>,
    cuenta: filas.length ? { pagados: completo, previsto, pagado: montoPagado } : null,
    formularios,
  };
}
