// Ventana del pedido → "Ver pagos". Con el permiso "Corregir pagos" cada pago tiene "Corregir" (components/CorregirPago.tsx);
// lo corregido muestra quién, cuándo, el motivo y cómo estaba. Montos claros y hora de Venezuela (fecha_ve, la convierte el servidor).
// Con Cashea: la inicial primero y lo que financió Cashea después, cada uno con su % del total del pedido.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCasheaDePedido, getCorreccionesDePedido } from '@/integrations/api';
import { CorregirPago, type BancoPago } from '@/components/CorregirPago';
import { MORADO, corto } from '@/components/CasheaCobro';

const nf = (n: number) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n: number) => `$${nf(n)}`;
/** "40 %" o "33,3 %" */
export const porcentaje = (parte: number, total: number) =>
  (total > 0 ? `${((parte / total) * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })}\u00a0%` : ''); // espacio que no se parte

/** "2026-12-12T15:38:00" (ya en hora de Venezuela) → "12 dic 2026, 3:38 p. m." */
function fechaTexto(f?: string | null) {
  const m = /^(\d{4})-(\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(f || ''));
  if (!m) return '';
  const h = Number(m[3]);
  return `${corto(`${m[1]}-${m[2]}`)} ${m[1]}, ${h % 12 || 12}:${m[4]} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

const conMoneda = (moneda: string, monto: number) => (moneda === '$' ? usd(monto) : `${moneda}\u00a0${nf(monto)}`);

type Correccion = { id: number; pago_id: number; motivo: string; usuario: string | null; fecha_ve: string;
  antes: { banco: string | null; forma: string | null; monto: number; moneda: string; referencia: string; dia: string } };

/** Cómo estaba antes de la corrección, en una línea */
const comoEstaba = (a: Correccion['antes']) => [a.forma, a.banco, conMoneda(a.moneda, Number(a.monto)),
  a.referencia ? `Ref. ${a.referencia}` : '', a.dia ? corto(a.dia) : ''].filter(Boolean).join(' · ');

export function PagosDelPedido({ pedidoId, pagos, total, onCerrar, puedeCorregir = false, bancos = [], formas = [], onCorregido }: {
  pedidoId: number;
  pagos: any[];
  total: number; // total del pedido, en $
  onCerrar: () => void;
  puedeCorregir?: boolean;
  bancos?: BancoPago[];
  formas?: { id: number; nombre: string }[];
  onCorregido?: () => void | Promise<void>;
}) {
  const qc = useQueryClient();
  const [corrigiendo, setCorrigiendo] = useState<number | null>(null);
  const qCorr = useQuery<Correccion[]>({ queryKey: ['correcciones-pagos', pedidoId], queryFn: () => getCorreccionesDePedido(pedidoId), staleTime: 30_000 });
  const correcciones = Array.isArray(qCorr.data) ? qCorr.data : [];
  const hayCashea = pagos.some((p) => p?.cashea_parte);
  // Mismos datos (y misma memoria) que la etiqueta "Cashea · ... llega ≈" de arriba
  const q = useQuery<any[]>({ queryKey: ['cashea-pedido', pedidoId], queryFn: () => getCasheaDePedido(pedidoId), staleTime: 30_000, enabled: hayCashea });
  const partes = Array.isArray(q.data) ? q.data : [];
  const cobradas = partes.filter((t: any) => t.estado === 'cobrada');
  const estadoCashea = partes.some((t: any) => t.estado === 'cancelado') ? 'Pedido cancelado'
    : partes.length > 0 && cobradas.length === partes.length ? `Cashea ya depositó${cobradas[cobradas.length - 1].cobrada ? ` (${corto(cobradas[cobradas.length - 1].cobrada)})` : ''}`
      : cobradas.length > 0 ? `Cashea depositó ${cobradas.length} de ${partes.length} partes` : 'Por cobrar a Cashea';
  const cuotas = pagos.find((p) => p?.cashea_cuotas)?.cashea_cuotas;

  const orden = (p: any) => (p?.cashea_parte === 'inicial' ? 0 : p?.cashea_parte === 'financiado' ? 2 : 1);
  const lista = hayCashea ? [...pagos].sort((a, b) => orden(a) - orden(b)) : pagos;

  return (
    <div id="payments-view-panel" className="mt-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-bell-mt text-[19px] font-normal">
          Pagos ({pagos.length}){hayCashea && <span className="ml-2 font-sans text-[13px] font-semibold" style={{ color: MORADO }}>Cashea{cuotas ? ` · ${cuotas} cuotas` : ''}</span>}
        </h3>
        <button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={onCerrar}>Cerrar</button>
      </div>
      {lista.length === 0 && <p className="text-sm text-muted-foreground">Este pedido no tiene pagos registrados.</p>}
      <ul className="space-y-2">
        {lista.map((p, i) => {
          const monto = Number(p?.monto) || 0;
          const moneda = String(p?.moneda || p?.banco?.moneda || p?.tasa_simbolo || '$');
          const enUsd = p?.monto_usd == null ? null : Number(p.monto_usd);
          const financiado = p?.cashea_parte === 'financiado';
          const pct = hayCashea && enUsd != null ? porcentaje(enUsd, total) : '';
          const titulo = financiado ? 'Financió Cashea' : p?.cashea_parte === 'inicial' ? 'Inicial' : 'Pago';
          const detalle = financiado
            ? [estadoCashea, p?.cashea_orden ? `orden ${p.cashea_orden}` : '']
            : [p?.forma_pago?.nombre || p?.forma_nombre || 'Sin forma de pago', p?.banco?.nombre || p?.banco_nombre || 'Sin banco', moneda !== '$' ? conMoneda(moneda, monto) : ''];
          const suyas = correcciones.filter((c) => Number(c.pago_id) === Number(p?.id));
          const abierto = corrigiendo != null && corrigiendo === Number(p?.id);
          return (
            <li key={p?.id ?? i} className={`rounded-xl border px-3.5 py-3 ${financiado ? 'border-[#ddd2f3] bg-[#f6f2fd]' : 'border-border bg-background'}`}>
             <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 text-[13px]">
                <p className="text-sm font-semibold" style={financiado ? { color: MORADO } : undefined}>{titulo}{pct && ` · ${pct}`}</p>
                <p className="mt-0.5 [overflow-wrap:anywhere]">{detalle.filter(Boolean).join(' · ')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {[!financiado && p?.referencia ? `Ref. ${p.referencia}` : '', fechaTexto(p?.fecha_ve)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <b className="shrink-0 whitespace-nowrap text-base font-semibold tabular-nums" style={financiado ? { color: MORADO } : undefined}>
                {enUsd != null ? usd(enUsd) : conMoneda(moneda, monto)}
              </b>
             </div>
              {suyas.length > 0 && (
                <div className="mt-2 space-y-1 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                  {suyas.map((c) => (
                    <p key={c.id} className="[overflow-wrap:anywhere]">
                      Corregido{c.usuario ? ` por ${c.usuario}` : ''} el {fechaTexto(c.fecha_ve)}: {c.motivo}
                      <span className="block text-amber-800/80">Antes: {comoEstaba(c.antes)}</span>
                    </p>
                  ))}
                </div>
              )}
              {puedeCorregir && !financiado && p?.id != null && !abierto && (
                <button type="button" className="mt-2 min-h-9 text-sm font-semibold underline underline-offset-4" onClick={() => setCorrigiendo(Number(p.id))}>
                  Corregir
                </button>
              )}
              {abierto && (
                <CorregirPago
                  pago={p}
                  bancos={bancos}
                  formasGlobales={formas}
                  onCancelar={() => setCorrigiendo(null)}
                  onListo={async () => {
                    setCorrigiendo(null);
                    await qc.invalidateQueries({ queryKey: ['correcciones-pagos', pedidoId] });
                    await onCorregido?.();
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {lista.length > 0 && (
        <div className="mt-3 flex items-baseline justify-between border-t border-border pt-3 text-sm">
          <span>Total del pedido</span><b className="text-base tabular-nums">{usd(total)}</b>
        </div>
      )}
    </div>
  );
}
