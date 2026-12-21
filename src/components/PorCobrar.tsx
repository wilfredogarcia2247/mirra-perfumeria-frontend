// Pedidos entregados sin pago (2026-12-18, decisión del dueño): regalía o "por cobrar" (lo paga después).
// Backend: services/porCobrar.js y PATCH /pedidos-venta/:id/por-cobrar. Solo cambia la marca del pedido.
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { marcarPedidoPorCobrar } from '@/integrations/api';

export type TipoSinPago = 'regalia' | 'por_cobrar';

/** Pregunta de "Sin registrar pago": ¿regalía o por cobrar? (marca el pedido; luego se produce y completa) */
export function ElegirSinPago({ abierto, onElegir }: { abierto: boolean; onElegir: (tipo: TipoSinPago | null) => void }) {
  return (
    <AlertDialog open={abierto} onOpenChange={(o) => { if (!o) onElegir(null); }}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Sin registrar pago</AlertDialogTitle>
          <AlertDialogDescription>
            ¿Este pedido se regala o el cliente lo paga después? Después se produce y se completa.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-2">
          <Button className="min-h-12 justify-start bg-foreground text-left text-white hover:bg-black" onClick={() => onElegir('por_cobrar')}>
            <span>
              <span className="block font-semibold">Por cobrar</span>
              <span className="block text-xs font-normal opacity-80">Se entrega ahora y lo paga después</span>
            </span>
          </Button>
          <Button variant="outline" className="min-h-12 justify-start text-left" onClick={() => onElegir('regalia')}>
            <span>
              <span className="block font-semibold">🎁 Regalía</span>
              <span className="block text-xs font-normal text-muted-foreground">No se cobra</span>
            </span>
          </Button>
        </div>
        <AlertDialogFooter>
          <Button variant="ghost" onClick={() => onElegir(null)}>Volver</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Marca en la ventana de un pedido sin pagos (completado o marcado al cobrar): "Regalía" o "Por cobrar", con botón para cambiarla. */
export function MarcaSinPago({ pedidoId, porCobrar, onCambio }: { pedidoId: number; porCobrar: boolean; onCambio: (porCobrar: boolean) => void }) {
  const [guardando, setGuardando] = useState(false);
  const cambiar = async () => {
    const nuevo = !porCobrar;
    if (!window.confirm(nuevo ? '¿Marcar este pedido como POR COBRAR? (el cliente lo paga después)' : '¿Marcar este pedido como REGALÍA? (no se cobra)')) return;
    setGuardando(true);
    try {
      await marcarPedidoPorCobrar(pedidoId, nuevo);
      onCambio(nuevo);
      toast.success(nuevo ? 'Marcado por cobrar' : 'Marcado como regalía');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cambiar');
    } finally {
      setGuardando(false);
    }
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${porCobrar ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-border bg-card'}`}>
      <span className="font-medium">{porCobrar ? 'Por cobrar' : '🎁 Regalía'}</span>
      <button type="button" onClick={cambiar} disabled={guardando} className="text-xs underline underline-offset-2 opacity-80 hover:opacity-100">
        {guardando ? '…' : porCobrar ? 'Es regalía' : 'Cambiar a por cobrar'}
      </button>
    </span>
  );
}
