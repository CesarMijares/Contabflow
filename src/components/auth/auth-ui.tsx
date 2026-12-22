import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';

/** Piezas comunes de las pantallas de acceso: login, registro, recuperar clave, correo y dos pasos. */

export const CAMPO =
  'h-[52px] rounded-lg border-[1.5px] border-[#D5DCE6] bg-white px-4 text-base text-[#0A1B33] placeholder:text-[#6B788C] transition-colors hover:border-[#A9B7CA] focus-visible:border-[#0B57B8] focus-visible:ring-4 focus-visible:ring-[#DBE9FB] focus-visible:ring-offset-0 aria-[invalid=true]:border-red-700 md:text-base';

export const ETIQUETA_CAMPO = 'text-sm font-semibold text-slate-900';

export const BOTON =
  'flex h-[54px] w-full items-center justify-center gap-2 rounded-lg bg-[#0B57B8] px-4 text-[17px] font-bold text-white transition hover:bg-[#08408A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B57B8] disabled:bg-[#5F7FA8]';

export const BOTON_BORDE =
  'flex h-[52px] w-full items-center justify-center gap-2 rounded-lg border-[1.5px] border-[#D5DCE6] bg-white px-4 text-base font-semibold text-slate-900 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B57B8] disabled:opacity-70';

export const ENLACE = 'font-semibold text-[#0B57B8] hover:text-[#08408A] hover:underline';

export function Encabezado({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="font-headline text-[32px] font-extrabold leading-[1.08] tracking-tight lg:text-[40px]">{titulo}</h1>
      {children && <p className="text-[#526077]">{children}</p>}
    </div>
  );
}

const AVISOS = {
  error: { clase: 'border-red-200 bg-red-50 text-red-800', Icono: AlertCircle },
  ok: { clase: 'border-green-200 bg-green-50 text-green-800', Icono: CheckCircle2 },
  info: { clase: 'border-blue-200 bg-blue-50 text-blue-900', Icono: Info },
  aviso: { clase: 'border-amber-200 bg-amber-50 text-amber-900', Icono: AlertCircle },
};

export function Aviso({ tono, children }: { tono: keyof typeof AVISOS; children: ReactNode }) {
  const { clase, Icono } = AVISOS[tono];
  return (
    <div role={tono === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-lg border px-3.5 py-2.5 ${clase}`}>
      <Icono className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
      <span className="min-w-0 text-sm leading-6">{children}</span>
    </div>
  );
}

export const Girando = () => <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />;
