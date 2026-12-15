import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';

// Movimientos (2026-12-15): lo que hay en el sistema − lo que apartan los pedidos pendientes = lo que
// la tienda puede vender. Las cuentas vienen hechas del servidor, con la misma regla de la tienda.
export interface Apartado {
  hay: number; apartado: number; libre: number; falta: number;
  pedidos: { id: number; cliente: string | null; fecha: string | null; gramos: number; detalle: string }[];
  tamanos: { ml: number; gramos: number; disponible: boolean }[];
}

const fmt = (n: number) => Number(n || 0).toLocaleString('es-VE', { maximumFractionDigits: 2 });
const diaDe = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function desdeCuando(f: string | null) {
  if (!f) return '';
  const d = new Date(f);
  const ayer = new Date(); ayer.setDate(ayer.getDate() - 1);
  const hora = d.toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' });
  if (diaDe(d) === diaDe(new Date())) return `desde hoy, ${hora}`;
  if (diaDe(d) === diaDe(ayer)) return `desde ayer, ${hora}`;
  return `desde el ${d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short' }).replace('.', '')}`;
}

function Cifra({ titulo, gramos, poco = false }: { titulo: string; gramos: number; poco?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="whitespace-nowrap text-[11px] font-medium text-muted-foreground md:text-[11.5px]">{titulo}</p>
      <p className={`mt-0.5 whitespace-nowrap font-bell-mt text-[23px] leading-tight md:text-[28px] ${poco ? 'text-[#9a6a12]' : ''}`}>
        {fmt(gramos)}<small className="ml-1 font-sans text-[13px] text-muted-foreground">g</small>
      </p>
    </div>
  );
}

export function EsenciaApartada({ datos }: { datos: Apartado }) {
  // En ámbar cuando lo libre ya no alcanza para un 30 ml
  const gramos30 = datos.tamanos.find((t) => t.ml === 30)?.gramos ?? 10;
  const signo = 'px-2 text-[17px] text-muted-foreground md:px-[22px] md:text-xl';
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center p-3.5 md:px-[18px] md:py-4">
        <Cifra titulo="En el sistema" gramos={datos.hay} />
        <span className={signo}>−</span>
        <Cifra titulo="Apartado" gramos={datos.apartado} />
        <span className={signo}>=</span>
        <Cifra titulo="Libre" gramos={datos.libre} poco={datos.libre < gramos30} />
      </div>
      {datos.falta > 0 && (
        <p className="border-t border-[#ead7ae] bg-[#fdf7ea] px-3.5 py-2.5 text-[12.5px] font-medium text-[#9a6a12] md:px-[18px]">
          Faltan {fmt(datos.falta)} g para preparar los pedidos pendientes.
        </p>
      )}
      <div className="max-h-[280px] divide-y divide-[#f0e9de] overflow-y-auto border-t border-[#f0e9de] px-3.5 md:px-[18px]">
        {datos.pedidos.length === 0 && <p className="py-3 text-[13px] text-muted-foreground">Ningún pedido pendiente aparta esta esencia.</p>}
        {datos.pedidos.map((p) => (
          <Link key={p.id} to={`/pedidos?pedido=${p.id}`} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
            <span className="min-w-0">
              <b className="font-semibold underline decoration-[#a8874a] underline-offset-[3px]">Pedido #{p.id}</b> · {p.detalle}
              <small className="mt-px block text-xs text-muted-foreground">{[p.cliente, desdeCuando(p.fecha)].filter(Boolean).join(' · ')}</small>
            </span>
            <span className="whitespace-nowrap font-semibold tabular-nums">{fmt(p.gramos)} g</span>
          </Link>
        ))}
      </div>
      {datos.tamanos.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-[#f0e9de] bg-[#fbf7f0] px-3.5 py-2.5 text-[12.5px] text-muted-foreground md:px-[18px]">
          <span>En la tienda:</span>
          {datos.tamanos.map((t) => (
            <span key={t.ml} className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${t.disponible ? 'border-border bg-card font-semibold text-foreground' : 'border-[#efe9df] bg-[#efe9df] font-medium text-[#7d7266]'}`}>
              {fmt(t.ml)} ml {t.disponible ? 'disponible' : 'agotado'}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
