// Botón "Copiar cierre para WhatsApp" del Cierre diario (texto en src/lib/mensajeCierre.ts).
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { armarMensajeCierre, copiarTexto } from '@/lib/mensajeCierre';

export default function CopiarCierre({ close, fecha }: { close: any; fecha: string }) {
  const [ver, setVer] = useState(false);
  const texto = useMemo(() => armarMensajeCierre(close, fecha), [close, fecha]);
  if (!texto) return null;

  const copiar = async () => {
    if (await copiarTexto(texto)) toast.success('Cierre copiado: pégalo en el grupo de WhatsApp y completa "Disponible en caja y bancos"');
    else {
      setVer(true);
      toast.error('No se pudo copiar solo: mantén presionado el mensaje para copiarlo');
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button onClick={copiar} className="min-h-11 flex-1 bg-foreground text-white hover:bg-black sm:flex-none">Copiar cierre para WhatsApp</Button>
        <Button variant="outline" onClick={() => setVer((v) => !v)} className="min-h-11">{ver ? 'Ocultar mensaje' : 'Ver mensaje'}</Button>
      </div>
      {ver && (
        <pre className="max-h-[420px] select-text overflow-auto whitespace-pre-wrap rounded-md border bg-white p-3 font-sans text-[13px] leading-relaxed">{texto}</pre>
      )}
    </div>
  );
}
