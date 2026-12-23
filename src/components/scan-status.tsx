'use client';

import Link from 'next/link';
import { ScanBarcode } from 'lucide-react';
import { cn } from '@/lib/utils';

export type EstadoLectura = { tono: 'ok' | 'aviso' | 'error'; texto: string; enlace?: { href: string; texto: string } } | null;

const TONOS = {
  ok: 'border-green-200 bg-green-50 text-green-900',
  aviso: 'border-amber-200 bg-amber-50 text-amber-900',
  error: 'border-red-200 bg-red-50 text-red-900',
};

/** Resultado de la última lectura del lector de código de barras (O-28). */
export function ScanStatus({ estado, ayuda }: { estado: EstadoLectura; ayuda: string }) {
  return (
    <p
      role="status"
      className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-sm', estado ? TONOS[estado.tono] : 'border-transparent px-0 py-0 text-muted-foreground')}
    >
      <ScanBarcode className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">
        {estado ? estado.texto : ayuda}
        {estado?.enlace ? (
          <>
            {' '}
            <Link href={estado.enlace.href} className="font-medium underline">
              {estado.enlace.texto}
            </Link>
          </>
        ) : null}
      </span>
    </p>
  );
}
