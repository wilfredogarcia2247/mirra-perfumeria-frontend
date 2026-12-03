// Botón "Cerrar el mes" / "Reabrir el mes" (solo Admin). Con el mes cerrado nadie agrega, cambia ni borra nada
// de ese mes (el servidor lo rechaza); el Admin lo puede reabrir. El mes en curso no se cierra.
import React, { useState } from 'react';
import { toast } from 'sonner';
import { cerrarMesContable, reabrirMesContable } from '@/integrations/api';
import { ResumenContable, mensajeError, nombreMesSolo } from './formato';
import { Caja, Ico } from './partes';
import { etiquetaSemana } from './Sueldos';

/** "A, B y C" */
function enLista(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

export default function CerrarMes({ r, onCambio }: { r: ResumenContable; onCambio: () => void }) {
  const [preguntar, setPreguntar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const nombre = nombreMesSolo(r.mes);
  const enCurso = r.mes >= r.hoy.slice(0, 7);

  // Lo que conviene revisar antes de cerrar
  const mensualesPend = (r.mensuales || []).filter((g) => g.estado !== 'pagado' && g.categoria !== 'prestamo').map((g) => g.descripcion || 'Gasto');
  const sueldosPend = (r.sueldos?.filas || []).filter((f) => f.estado !== 'pagado');
  const partes = [...mensualesPend];
  if (sueldosPend.length) {
    const semanas = Array.from(new Set(sueldosPend.map((f) => f.semana_inicio))).sort().map(etiquetaSemana);
    const cuantos = sueldosPend.length === 1 ? 'un sueldo' : `${sueldosPend.length} sueldos`;
    partes.push(semanas.length > 2
      ? `${cuantos} de ${semanas.length} semanas`
      : `${cuantos} de la semana${semanas.length > 1 ? 's' : ''} ${enLista(semanas)}`);
  }
  const totalPend = mensualesPend.length + sueldosPend.length;
  const sinCosto = r.cifras?.frascos_sin_costo || 0;

  const cerrar = async () => {
    setGuardando(true);
    try {
      await cerrarMesContable(r.mes);
      toast.success(`${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} quedó cerrado`);
      setPreguntar(false);
      onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardando(false); }
  };
  const reabrir = async () => {
    if (!window.confirm(`¿Reabrir ${nombre}? Se podrán agregar, cambiar y borrar gastos de ese mes otra vez.`)) return;
    setGuardando(true);
    try {
      await reabrirMesContable(r.mes);
      toast.success(`${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} está abierto otra vez`);
      onCambio();
    } catch (e) { toast.error(mensajeError(e)); } finally { setGuardando(false); }
  };

  if (r.cerrado) {
    return <button type="button" className="btn sec" disabled={guardando} onClick={reabrir}>Reabrir el mes</button>;
  }
  return (
    <>
      <button type="button" className="btn sec" disabled={enCurso || guardando}
        title={enCurso ? `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} aún no termina` : undefined}
        onClick={() => setPreguntar(true)}>{Ico.candado}Cerrar el mes</button>
      <Caja abierta={preguntar} onCerrar={() => { if (!guardando) setPreguntar(false); }}>
        <div className="caja" role="dialog" aria-label={`¿Cerrar ${nombre}?`}>
          <h3>¿Cerrar {nombre}?</h3>
          <p>Al cerrarlo, nadie podrá agregar, cambiar ni borrar gastos de {nombre}. Tú puedes reabrirlo si hace falta.</p>
          {(totalPend > 0 || sinCosto > 0) ? (
            <>
              <p><b style={{ color: 'var(--tinta)' }}>Antes de cerrar, revisa:</b></p>
              <ul>
                {totalPend > 0 && <li>{totalPend === 1 ? '1 pago mensual pendiente' : `${totalPend} pagos mensuales pendientes`}: {enLista(partes)}.</li>}
                {sinCosto > 0 && <li>{sinCosto === 1 ? '1 frasco vendido' : `${sinCosto.toLocaleString('es-VE')} frascos vendidos`} con la fórmula sin costo.</li>}
              </ul>
            </>
          ) : <p>Todo está pagado y todos los frascos vendidos tienen costo.</p>}
          <div className="bt2">
            <button type="button" className="btn sec" disabled={guardando} onClick={() => setPreguntar(false)}>Todavía no</button>
            <button type="button" className="btn" disabled={guardando} onClick={cerrar}>{guardando ? 'Cerrando…' : `Cerrar ${nombre}`}</button>
          </div>
        </div>
      </Caja>
    </>
  );
}
