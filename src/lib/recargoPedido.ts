// Motivos fijos de un recargo del pedido. Contabilidad los separa por este texto (back: services/recargosPedido.js):
// el delivery lo paga el cliente y sale igual (no suma); los demás recargos sí suman a "Te quedó".
// Llavero (2026-12-18): el Cierre diario cuenta bolsas y llaveros como adicionales (back services/mensajeCierre.js).
export const MOTIVOS_RECARGO = ['Delivery', 'Bolsa de regalo', 'Llavero'];

/** Opción de la lista que corresponde a un motivo guardado: uno fijo, 'otro' (texto libre) o '' (sin elegir). */
export function opcionRecargo(motivo: string | null | undefined): string {
  const m = String(motivo || '').trim().toLowerCase();
  if (!m) return '';
  return MOTIVOS_RECARGO.find((x) => x.toLowerCase() === m) || 'otro';
}
