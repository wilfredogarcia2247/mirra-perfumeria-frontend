// Cierre diario → "Deliverys de hoy": cuánto se le pagó al motorizado por cada pedido. Queda en Contabilidad
// (gasto "Delivery a clientes", un solo lugar): si alguien ya lo anotó allá, se dice de quién es y no se repite.
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { guardarDeliverysDelCierre } from '@/integrations/api';
import { leerNumero, mensajeError } from '@/components/contabilidad/formato';
import { type CierreDia, conMoneda, enBs, n, usd } from './tipos';

type Otro = { gasto_id?: number; descripcion: string; monto: string; antes?: { descripcion: string; monto: string }; fijo?: boolean };
const limpio = (t: string | null) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** '' = sin anotar (null); 0 = no hubo que pagar; NaN = no se entiende */
const leer = (t: string): number | null => (t.trim() ? leerNumero(t) : null);

export default function Deliverys({ dia, fecha, onCerrar, onGuardado }: { dia: CierreDia; fecha: string; onCerrar: () => void; onGuardado: () => Promise<void> }) {
  const d = dia.deliverys;
  const inicial = useMemo(() => Object.fromEntries(d.lista.map((x) => [x.pedido_id, x.monto == null ? '' : x.monto === 0 ? '0' : n(x.monto)])), [d]);
  const [montos, setMontos] = useState<Record<number, string>>(inicial);
  const [otros, setOtros] = useState<Otro[]>(() => d.otros.map((g) => {
    const antes = { descripcion: g.descripcion || '', monto: n(g.monto) };
    return { gasto_id: g.id, ...antes, antes, fijo: !g.editable || g.moneda !== 'BS' };
  }));
  // Los ya anotados en Contabilidad: si dice el nombre de un solo cliente de la lista, se propone
  const [dequien, setDequien] = useState<Record<number, string>>(() => {
    const r: Record<number, string> = {};
    const usados = new Set<number>();
    for (const g of d.sin_asignar) {
      const texto = limpio(`${g.descripcion} ${g.nota}`);
      const cual = d.lista.filter((x) => x.estado === 'falta' && !usados.has(x.pedido_id)
        && (texto.includes(`#${x.pedido_id}`) || (limpio(x.cliente).trim().length > 4 && texto.includes(limpio(x.cliente).trim()))));
      if (cual.length === 1) { r[g.id] = String(cual[0].pedido_id); usados.add(cual[0].pedido_id); }
    }
    return r;
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const asignado = (pedidoId: number) => d.sin_asignar.find((g) => dequien[g.id] === String(pedidoId));
  const faltan = d.lista.filter((x) => x.estado === 'falta');
  const suma = (lista: (string | undefined)[]) => lista.reduce((s, t) => s + (leer(t || '') || 0), 0);
  const editables = d.lista.filter((x) => x.editable);
  const total = d.total_bs
    - suma(editables.map((x) => inicial[x.pedido_id])) + suma(editables.filter((x) => !asignado(x.pedido_id)).map((x) => montos[x.pedido_id]))
    - suma(otros.filter((o) => !o.fijo).map((o) => o.antes?.monto)) + suma(otros.filter((o) => !o.fijo).map((o) => o.monto));

  const guardar = async () => {
    setError('');
    const cambiados = editables.filter((x) => !asignado(x.pedido_id) && montos[x.pedido_id] !== inicial[x.pedido_id])
      .map((x) => ({ pedido_id: x.pedido_id, monto: leer(montos[x.pedido_id]) }));
    const nuevos = otros.filter((o) => !o.fijo && (!o.antes ? o.monto.trim() : o.monto !== o.antes.monto || o.descripcion !== o.antes.descripcion))
      .map((o) => ({ gasto_id: o.gasto_id, descripcion: o.descripcion.trim(), monto: leer(o.monto) }));
    if ([...cambiados, ...nuevos].some((x) => x.monto != null && !(x.monto >= 0))) { setError('Hay un monto que no se entiende. Escríbelo así: 2.400,00'); return; }
    const asignar = d.sin_asignar.filter((g) => dequien[g.id]).map((g) => {
      const v = dequien[g.id];
      return v === 'todos' || v === 'otro' ? { gasto_id: g.id, a: v as 'todos' | 'otro' } : { gasto_id: g.id, a: 'pedido' as const, pedido_id: Number(v) };
    });
    if (!cambiados.length && !nuevos.length && !asignar.length) { onCerrar(); return; }
    setGuardando(true);
    try {
      await guardarDeliverysDelCierre({ fecha, asignar, pedidos: cambiados, otros: nuevos });
    } catch (e) {
      setError(mensajeError(e));
      setGuardando(false);
      return;
    }
    toast.success('Deliverys guardados en Contabilidad');
    await onGuardado();
    onCerrar();
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !guardando) onCerrar(); }}>
      <DialogContent className="cierre cierre-ventana" onInput={() => setError('')} onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="h2">Deliverys de este día</DialogTitle>
        <DialogDescription className="ay">Escribe cuánto se le pagó al motorizado, en Bs. Vacío = falta anotarlo. 0 = no hubo que pagar.</DialogDescription>

        {d.sin_asignar.map((g) => (
          <div className="mal mano" key={g.id}>
            <b>Ya hay uno anotado en Contabilidad: {conMoneda(g.monto, g.moneda)}</b>
            <p>{[g.descripcion, g.nota].filter(Boolean).join(' · ') || 'Sin descripción'}. Elige de quién es, para no anotarlo dos veces.</p>
            <select aria-label="De quién es" value={dequien[g.id] || ''} onChange={(e) => setDequien((v) => ({ ...v, [g.id]: e.target.value }))}>
              <option value="">Elegir…</option>
              {faltan.filter((x) => { const a = asignado(x.pedido_id); return !a || a.id === g.id; }).map((x) => (
                <option key={x.pedido_id} value={x.pedido_id}>{x.cliente || 'Cliente'} · #{x.pedido_id}</option>
              ))}
              {faltan.length > 1 && <option value="todos">Es de todos los que faltan</option>}
              <option value="otro">Es de otro día</option>
            </select>
          </div>
        ))}

        <div>
          {d.lista.length === 0 && <p className="ay">Este día no hubo pedidos con delivery.</p>}
          {d.lista.map((x) => {
            const a = asignado(x.pedido_id);
            const cobro = x.cobrado_usd > 0 ? `Le cobramos ${usd(x.cobrado_usd)}` : 'Sin delivery cobrado';
            return (
              <label className="dl" key={x.pedido_id}>
                <span>{x.cliente || 'Cliente'} · #{x.pedido_id}
                  <small>{a ? 'Ya anotado en Contabilidad' : x.estado === 'junto' ? 'Anotado junto con otros' : cobro}</small></span>
                {x.estado === 'junto' ? <b className="listo">✓</b> : (
                  <div>
                    <input inputMode="decimal" aria-label={`Pagado por el pedido ${x.pedido_id}`} disabled={!!a || !x.editable}
                      value={a ? n(a.monto) : montos[x.pedido_id]} onChange={(e) => setMontos((m) => ({ ...m, [x.pedido_id]: e.target.value }))} />
                    {(a ? a.moneda : x.moneda) === 'BS' ? 'Bs' : '$'}
                  </div>
                )}
              </label>
            );
          })}
          {otros.map((o, i) => (
            <div className="dl" key={o.gasto_id ?? `n${i}`}>
              <span><input className="nom" placeholder="Cliente o pedido" aria-label="Cliente o pedido" disabled={o.fijo} value={o.descripcion}
                onChange={(e) => setOtros((l) => l.map((y, j) => (j === i ? { ...y, descripcion: e.target.value } : y)))} /></span>
              <div><input inputMode="decimal" aria-label="Monto en bolívares" disabled={o.fijo} value={o.monto}
                onChange={(e) => setOtros((l) => l.map((y, j) => (j === i ? { ...y, monto: e.target.value } : y)))} />Bs</div>
            </div>
          ))}
        </div>
        <button type="button" className="otro" onClick={() => setOtros((l) => [...l, { descripcion: '', monto: '' }])}>+ Agregar otro delivery</button>
        <div className="f tot"><span>Total pagado</span><span>{enBs(total)}</span></div>
        {error && <p role="alert" className="falta">{error}</p>}
        <button type="button" className="grande" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="link" disabled={guardando} onClick={onCerrar}>Cancelar</button>
      </DialogContent>
    </Dialog>
  );
}
