'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, FileText, Loader2, Mail, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ticketHtml } from '@/lib/pos-emision';

export type PosOutcome = {
  estado: 'guardando' | 'enviando' | 'autorizada' | 'pendiente' | 'rechazada';
  invoiceId?: string;
  numero?: string;
  claveAcceso?: string;
  contabilizada?: boolean;
  motivos?: string[];
  fecha: string;
  cliente: string;
  identificacion: string;
  email: string;
  medio: string;
  cuenta: string;
  recibido: number;
  items: Array<{ nombre: string; cantidad: number; total: number }>;
  subtotal: number;
  iva: number;
  total: number;
};

type Props = {
  resultado: PosOutcome;
  empresa: { nombre: string; ruc: string };
  companyId: string;
  getToken: () => Promise<string>;
  onClose: () => void;
};

const money = (n: number) => `$${new Intl.NumberFormat('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** Avance y resultado de la venta: guardada, enviada al SRI y autorizada, pendiente o rechazada. */
export function PosResult({ resultado: r, empresa, companyId, getToken, onClose }: Props) {
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);
  const enCurso = r.estado === 'guardando' || r.estado === 'enviando';

  const hacer = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMensaje('');
    try {
      await fn();
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : 'No se pudo completar.');
    } finally {
      setBusy(false);
    }
  };

  const imprimir = () => {
    // Un iframe evita que el navegador bloquee la ventana emergente.
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = ticketHtml({
      empresa: empresa.nombre,
      ruc: empresa.ruc,
      numero: r.numero ?? '',
      fecha: r.fecha,
      cliente: r.cliente,
      identificacion: r.identificacion,
      claveAcceso: r.claveAcceso ?? '',
      pago: r.medio,
      items: r.items,
      subtotal: r.subtotal,
      iva: r.iva,
      total: r.total,
      recibido: r.recibido || undefined,
    });
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 60_000);
    };
    document.body.appendChild(frame);
  };

  const verRide = () =>
    hacer(async () => {
      const res = await fetch(`/api/facturacion/${r.invoiceId}/ride?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${await getToken()}` },
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'No se pudo abrir el RIDE.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = `RIDE-${r.numero}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    });

  const enviarCorreo = () =>
    hacer(async () => {
      const res = await fetch(`/api/facturacion/${r.invoiceId}/enviar-correo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: r.email }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'No se pudo enviar el correo.');
      setMensaje(`Factura enviada a ${r.email}.`);
    });

  const pasos = [
    { texto: 'Venta guardada', listo: r.estado !== 'guardando' },
    { texto: 'Factura firmada y enviada al SRI', listo: !enCurso },
  ];
  const caja = 'rounded-md p-3 font-medium';

  return (
    <Dialog open onOpenChange={(open) => !open && !enCurso && onClose()}>
      <DialogContent className="w-[calc(100vw-16px)] max-w-lg">
        <DialogHeader>
          <DialogTitle>{enCurso ? 'Emitiendo la factura' : 'Resultado de la venta'}</DialogTitle>
          <DialogDescription>
            {r.cliente} · {money(r.total)}
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2 text-sm">
          {pasos.map((p) => (
            <li key={p.texto} className={`flex items-center gap-2 ${p.listo ? 'text-green-700' : 'text-muted-foreground'}`}>
              {p.listo ? <Check className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
              {p.texto}
            </li>
          ))}
        </ul>

        <div aria-live="polite" className="space-y-3 text-sm">
          {r.estado === 'autorizada' && (
            <>
              <p className={`${caja} bg-green-50 text-green-800`}>Factura {r.numero} autorizada</p>
              {r.recibido > r.total && <p className="text-base">Vuelto: <b>{money(r.recibido - r.total)}</b></p>}
              <p>
                {r.contabilizada
                  ? `El cobro entra a ${r.cuenta}. Se registraron la venta, el IVA y el costo.`
                  : 'La factura es válida, pero no se pudo contabilizar. Revísala en Facturas.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={imprimir}><Printer className="mr-2 h-4 w-4" />Imprimir ticket</Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void verRide()}><FileText className="mr-2 h-4 w-4" />Descargar RIDE</Button>
                {r.email && <Button variant="outline" size="sm" disabled={busy} onClick={() => void enviarCorreo()}><Mail className="mr-2 h-4 w-4" />Enviar por correo</Button>}
              </div>
            </>
          )}
          {r.estado === 'pendiente' && (
            <>
              <p className={`${caja} bg-amber-50 text-amber-900`}>Venta guardada. Factura pendiente de autorizar.</p>
              <p>El SRI no respondió. El sistema la reenviará solo. La mercadería ya quedó reservada; el cobro y el asiento se registran cuando se autorice.</p>
            </>
          )}
          {r.estado === 'rechazada' && (
            <>
              <p className={`${caja} bg-red-50 text-red-800`}>El SRI rechazó la factura. No entregues la mercadería todavía.</p>
              {r.motivos?.map((m) => <p key={m}>{m}</p>)}
              <p>No se registró el cobro y el inventario volvió a su lugar. El carrito sigue listo para corregir y reenviar.</p>
            </>
          )}
          {mensaje && <p>{mensaje}</p>}
        </div>

        {!enCurso && (
          <div className="flex justify-end gap-2">
            {r.invoiceId && r.estado !== 'autorizada' && (
              <Button asChild variant="outline"><Link href={`/facturacion/${r.invoiceId}`}>Ver en Facturas</Link></Button>
            )}
            <Button onClick={onClose}>{r.estado === 'rechazada' ? 'Corregir la venta' : 'Nueva venta'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
