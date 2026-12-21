// Ventana del pedido → Ver pagos → "Corregir" (permiso "Corregir pagos"). Cambia banco, forma de pago, monto,
// referencia y día de un pago ya anotado; pide el motivo. El servidor guarda cómo estaba (services/corregirPago.js).
// Cashea (2026-12-21): la parte que financió Cashea solo cambia el día; al cambiar el día de la inicial,
// el servidor mueve también la parte financiada al mismo día.
import { useMemo, useState } from 'react';
import { corregirPago } from '@/integrations/api';

type Forma = { id: number; nombre: string };
export type BancoPago = { id: number; nombre: string; moneda?: string | null; formas_pago?: Forma[] };

const monedaDe = (m?: string | null) => {
  const t = String(m || '').trim().toUpperCase();
  if (/^(BS|VES|VEF)/.test(t)) return 'Bs';
  if (t === 'USDT') return 'USDT';
  return '$';
};
const hoy = () => new Date().toLocaleDateString('en-CA');
/** "1.234,56" / "1234,56" / "1234.56" → número */
const leerMonto = (v: string) => {
  const s = v.trim().replace(/\s/g, '');
  if (!s) return NaN;
  return s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s);
};
const montoTexto = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100).replace('.', ',') : '');

const campo = 'h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm';

export function CorregirPago({ pago, bancos, formasGlobales, onListo, onCancelar }: {
  pago: any;
  bancos: BancoPago[];
  formasGlobales: Forma[];
  onListo: () => void | Promise<void>;
  onCancelar: () => void;
}) {
  // La cuenta Cashea es solo para lo que financia Cashea
  const opciones = useMemo(() => bancos.filter((b) => !/cashea/i.test(b.nombre || '')), [bancos]);
  const [bancoId, setBancoId] = useState<number | null>(pago?.banco_id ?? null);
  const banco = opciones.find((b) => b.id === bancoId) || null;
  const formas = banco?.formas_pago && banco.formas_pago.length > 0 ? banco.formas_pago : formasGlobales;
  const [formaId, setFormaId] = useState<number | null>(pago?.forma_pago_id ?? null);
  const [monto, setMonto] = useState(montoTexto(Number(pago?.monto)));
  const [referencia, setReferencia] = useState(String(pago?.referencia || ''));
  const diaInicial = String(pago?.fecha_ve || '').slice(0, 10);
  const [dia, setDia] = useState(diaInicial);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const soloDia = pago?.cashea_parte === 'financiado';
  const esInicial = pago?.cashea_parte === 'inicial';

  const monedaAntes = monedaDe(pago?.banco_moneda || pago?.banco?.moneda || pago?.tasa_simbolo || (pago?.moneda === 'Bs' ? 'BS' : pago?.moneda));
  const monedaNueva = banco ? monedaDe(banco.moneda) : monedaAntes;
  const cambiaMoneda = banco != null && monedaNueva !== monedaAntes;
  const formaValida = formaId != null && formas.some((f) => f.id === formaId);

  const elegirBanco = (id: number) => {
    setBancoId(id);
    const b = opciones.find((x) => x.id === id);
    const fs = b?.formas_pago && b.formas_pago.length > 0 ? b.formas_pago : formasGlobales;
    if (!fs.some((f) => f.id === formaId)) setFormaId(fs.length === 1 ? fs[0].id : null);
  };

  const guardar = async () => {
    setError('');
    if (soloDia) {
      if (!dia || dia === diaInicial) return setError('Elige el día nuevo');
      if (motivo.trim().length < 3) return setError('Escribe el motivo de la corrección');
      setGuardando(true);
      try {
        await corregirPago(Number(pago.id), { dia, motivo: motivo.trim() });
        await onListo();
      } catch (e: any) {
        setError(e?.message || 'No se pudo corregir el pago');
      } finally {
        setGuardando(false);
      }
      return;
    }
    const n = leerMonto(monto);
    if (bancoId == null) return setError('Elige el banco');
    if (!formaValida) return setError('Elige la forma de pago');
    if (!Number.isFinite(n) || n <= 0) return setError('Escribe un monto mayor que 0');
    if (motivo.trim().length < 3) return setError('Escribe el motivo de la corrección');
    setGuardando(true);
    try {
      await corregirPago(Number(pago.id), {
        banco_id: bancoId,
        forma_pago_id: formaId as number,
        monto: n,
        referencia: referencia.trim(),
        // El día solo se manda si se cambió (así no se mueve la hora guardada)
        ...(dia && dia !== diaInicial ? { dia } : {}),
        motivo: motivo.trim(),
      });
      await onListo();
    } catch (e: any) {
      setError(e?.message || 'No se pudo corregir el pago');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      {soloDia && (
        <p className="text-xs text-muted-foreground">En la parte de Cashea solo se cambia el día: de él salen la semana del depósito y la 2.ª parte.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {!soloDia && (<>
        <label className="block text-xs font-medium">
          Banco o cuenta
          <select className={`${campo} mt-1`} value={bancoId ?? ''} onChange={(e) => elegirBanco(Number(e.target.value))}>
            {bancoId == null && <option value="">Elige…</option>}
            {opciones.map((b) => <option key={b.id} value={b.id}>{b.nombre} ({monedaDe(b.moneda)})</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium">
          Forma de pago
          <select className={`${campo} mt-1`} value={formaValida ? String(formaId) : ''} onChange={(e) => setFormaId(Number(e.target.value))}>
            {!formaValida && <option value="">Elige…</option>}
            {formas.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium">
          Monto en {monedaNueva}
          <input className={`${campo} mt-1 tabular-nums`} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} />
        </label>
        <label className="block text-xs font-medium">
          Referencia
          <input className={`${campo} mt-1`} inputMode="numeric" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
        </label>
        </>)}
        <label className="block text-xs font-medium">
          Día del pago
          <input type="date" className={`${campo} mt-1`} value={dia} max={hoy()} onChange={(e) => setDia(e.target.value)} />
        </label>
      </div>
      {esInicial && dia && dia !== diaInicial && (
        <p role="status" className="rounded-md border border-[#ddd2f3] bg-[#f6f2fd] px-3 py-2 text-xs text-[#5b3fa0]">
          La parte que financió Cashea también pasa a este día.
        </p>
      )}
      {!soloDia && cambiaMoneda && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Este banco es en {monedaNueva} y el pago estaba en {monedaAntes}: escribe el monto en {monedaNueva}.
        </p>
      )}
      <label className="block text-xs font-medium">
        Motivo de la corrección
        <textarea
          className="mt-1 min-h-[64px] w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm"
          maxLength={300}
          placeholder="Ej.: estaba anotado en Provincial y llegó a Bancamiga"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={guardando} onClick={guardar}
          className="min-h-11 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {guardando ? 'Guardando…' : 'Guardar corrección'}
        </button>
        <button type="button" disabled={guardando} onClick={onCancelar} className="min-h-11 rounded-md border border-border px-4 text-sm font-semibold">
          Cancelar
        </button>
      </div>
    </div>
  );
}
