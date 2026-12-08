'use client';

import Link from 'next/link';
import { useState } from 'react';
import { FileText, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LEGAL_DOCUMENTS } from '@/lib/legal';

export function LegalAcceptanceDialog({
  open,
  onAccept,
}: {
  open: boolean;
  onAccept: () => Promise<void>;
}) {
  const [isAccepting, setIsAccepting] = useState(false);

  const handleAccept = async () => {
    setIsAccepting(true);
    try {
      await onAccept();
    } finally {
      setIsAccepting(false);
    }
  };

  return (
    <Dialog open={open}>
      <DialogContent
        className="max-h-[92vh] max-w-3xl overflow-y-auto"
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-md bg-blue-50 text-blue-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <DialogTitle>Términos, privacidad y uso responsable</DialogTitle>
          <DialogDescription>
            Para continuar usando ContabFlow debes aceptar la versión vigente de los términos y la política de protección de datos.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm leading-6 text-slate-700">
          <div className="rounded-md border bg-slate-50 p-4">
            <p className="font-semibold text-slate-950">Resumen operativo</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>ContabFlow es una plataforma SaaS de apoyo contable, tributario y operativo.</li>
              <li>El cliente conserva responsabilidad sobre la veracidad de sus datos, declaraciones y soportes.</li>
              <li>La suscripción vencida puede pasar a modo restringido o solo lectura hasta regularizar el pago.</li>
              <li>Está prohibida la reventa, sublicenciamiento, copia o explotación no autorizada del sistema.</li>
              <li>El cliente puede solicitar baja del servicio y eliminación o entrega de sus datos conforme a la ley aplicable.</li>
            </ul>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href={LEGAL_DOCUMENTS.termsUrl}
              target="_blank"
              className="flex items-center gap-3 rounded-md border p-3 text-blue-700 hover:bg-blue-50"
            >
              <FileText className="h-5 w-5" />
              Ver términos y condiciones
            </Link>
            <Link
              href={LEGAL_DOCUMENTS.privacyUrl}
              target="_blank"
              className="flex items-center gap-3 rounded-md border p-3 text-blue-700 hover:bg-blue-50"
            >
              <ShieldCheck className="h-5 w-5" />
              Ver política de protección de datos
            </Link>
            <Link
              href={LEGAL_DOCUMENTS.dpaUrl}
              target="_blank"
              className="flex items-center gap-3 rounded-md border p-3 text-blue-700 hover:bg-blue-50 sm:col-span-2"
            >
              <FileText className="h-5 w-5" />
              Ver acuerdo de encargo del tratamiento de datos
            </Link>
          </div>

          <p className="text-xs text-muted-foreground">
            Al aceptar confirmas que tienes autorización para vincular a tu empresa, que aceptas el acuerdo de encargo del tratamiento de datos en nombre de ella, que usarás la plataforma conforme a la normativa ecuatoriana aplicable y que entiendes las reglas de conservación, baja y eliminación de datos.
          </p>
        </div>

        <DialogFooter>
          <Button onClick={() => void handleAccept()} disabled={isAccepting}>
            {isAccepting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Acepto y continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
