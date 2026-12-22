'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import type { LoginMode } from '@/components/auth/login-form';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { proximoVencimiento } from '@/lib/proximo-vencimiento';

const TITULAR = 'font-headline font-extrabold tracking-tight';

const VISTAS = {
  empresa: {
    titular: 'Cada factura llega sola a tu contabilidad.',
    pantalla: 'Resumen',
    menu: ['Resumen', 'Ventas', 'Compras', 'Inventario', 'Bancos', 'Nómina e IESS', 'Impuestos', 'Contabilidad'],
    cifras: [['Por cobrar', '8.359,00'], ['Por pagar', '6.640,00'], ['Inventario', '10.406,00']],
    columnas: ['Cliente', 'Total', 'SRI'],
    filas: [
      ['Supermercado La Floresta', '4.909,00', 'Autorizada'],
      ['Panificadora Dulce Hogar', '1.440,00', 'Autorizada'],
      ['Tecnosoluciones del Centro', '920,00', 'Autorizada'],
      ['Ferretería El Constructor', '615,25', 'Autorizada'],
    ],
    aviso: ['Factura autorizada por el SRI', 'El asiento ya está en tu libro diario.'],
  },
  contador: {
    titular: 'Sabes qué cliente vence primero.',
    pantalla: 'Mi estudio',
    menu: ['Resumen', 'Mi estudio', 'Ventas', 'Compras', 'Impuestos', 'Contabilidad'],
    cifras: [['Empresas', '3'], ['Por declarar', '2'], ['Al día', '1']],
    columnas: ['Empresa', 'IVA', 'Retenciones'],
    filas: [
      ['Andina Distribuidora', 'Generado', 'Generado'],
      ['Tecnosoluciones del Centro', 'Generado', 'Pendiente'],
      ['Agroandes', 'Pendiente', 'Pendiente'],
    ],
    aviso: ['Agroandes vence pronto', 'Faltan el 104 y el 103 del mes.'],
  },
} as const;

const ETIQUETA: Record<string, string> = {
  Autorizada: 'bg-green-100 text-green-700',
  Generado: 'bg-green-100 text-green-700',
  Pendiente: 'bg-amber-100 text-amber-800',
};

function Vencimiento() {
  // Se calcula en el navegador: la página se genera una sola vez y la fecha cambia cada día.
  const [v, setV] = useState<ReturnType<typeof proximoVencimiento> | null>(null);
  useEffect(() => setV(proximoVencimiento(hoyEcuador())), []);
  if (!v) return <div className="h-[58px]" />;
  const fecha = new Intl.DateTimeFormat('es-EC', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${v.fecha}T12:00:00Z`));
  return (
    <div className="relative flex items-center gap-3.5">
      <span className={`grid h-[58px] w-[58px] flex-none place-items-center rounded-lg bg-white text-[26px] text-[#0B57B8] ${TITULAR}`} aria-hidden="true">
        {Number(v.fecha.slice(8))}
      </span>
      <p className="text-[15px] leading-snug">
        <strong className="block text-[17px]">
          {v.dias === 0 ? 'Vence hoy, ' : v.dias === 1 ? 'Vence mañana, ' : 'Próximo vencimiento: '}
          {fecha}
        </strong>
        Declaración mensual de los RUC con noveno dígito {v.digitos.join(' y ')}
      </p>
    </div>
  );
}

const Bloque = ({ className }: { className: string }) => <span className={`block animate-pulse rounded-[5px] bg-[#D5D9E0] motion-reduce:animate-none ${className}`} />;

/** La aplicación por dentro, con datos de ejemplo. Es una ilustración: los lectores de pantalla la omiten. */
function VistaApp({ modo, cargando }: { modo: LoginMode; cargando: boolean }) {
  const v = VISTAS[modo];
  const celdas = 'grid grid-cols-[1.5fr_1fr_1fr] gap-3 px-3.5 py-2.5';
  return (
    <div
      aria-hidden="true"
      className={`relative grid min-h-[360px] flex-1 overflow-hidden bg-[#F4F4F5] text-sm text-slate-950 shadow-[0_-4px_60px_rgba(3,25,60,0.45)] lg:grid-cols-[168px_minmax(520px,1fr)] ${cargando ? '' : 'rounded-tl-xl'}`}
    >
      <div className="hidden border-r border-zinc-200 bg-white px-2.5 py-4 lg:block">
        <Image src="/imagenes/contabflow-logo-grande.webp" alt="" width={900} height={143} className="mx-1.5 mb-3 h-auto w-[132px]" />
        {v.menu.map((opcion) => (
          <div key={opcion} className={`rounded-[5px] px-2.5 py-[7px] ${opcion === v.pantalla ? 'bg-gradient-to-r from-blue-50 to-blue-100 font-semibold text-blue-700' : 'text-gray-700'}`}>
            {opcion}
          </div>
        ))}
      </div>
      <div className="p-5">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          {cargando ? <Bloque className="h-7 w-44" /> : <p className="font-headline text-[21px] font-bold">{v.pantalla}</p>}
          {!cargando && <span className="text-[13px] text-zinc-600">Datos de ejemplo</span>}
        </div>
        <div className="mb-3.5 grid grid-cols-3 gap-2.5">
          {v.cifras.map(([nombre, valor]) => (
            <div key={nombre} className="rounded-[5px] border border-zinc-200 bg-white px-3.5 py-3 text-zinc-600">
              {cargando ? <Bloque className="mb-2 h-4 w-3/5" /> : nombre}
              {cargando ? <Bloque className="h-6 w-4/5" /> : <b className="block font-headline text-[21px] tabular-nums text-slate-950">{valor}</b>}
            </div>
          ))}
        </div>
        <div className="overflow-hidden rounded-[5px] border border-zinc-200 bg-white">
          <div className={`${celdas} bg-blue-50 font-semibold text-blue-950`}>
            {v.columnas.map((c) => (cargando ? <Bloque key={c} className="h-4 w-16" /> : <span key={c}>{c}</span>))}
          </div>
          {v.filas.map((fila) => (
            <div key={fila[0]} className={`${celdas} border-t border-zinc-200`}>
              {fila.map((dato, i) =>
                cargando ? (
                  <Bloque key={i} className="h-4 w-3/4" />
                ) : (
                  <span key={i} className={ETIQUETA[dato] ? `justify-self-start rounded-full px-2.5 text-[13px] font-semibold ${ETIQUETA[dato]}` : 'tabular-nums'}>
                    {dato}
                  </span>
                )
              )}
            </div>
          ))}
        </div>
      </div>
      {!cargando && (
        <div className="absolute bottom-5 right-5 w-[290px] overflow-hidden rounded-[5px] border border-zinc-200 bg-white px-4 pb-4 pt-3 text-zinc-600 shadow-[0_12px_34px_rgba(3,25,60,0.25)]">
          <b className="block text-[15px] text-slate-950">{v.aviso[0]}</b>
          {v.aviso[1]}
          <span className={`absolute bottom-0 left-0 h-1 w-[64%] ${modo === 'empresa' ? 'bg-green-600' : 'bg-amber-500'}`} />
        </div>
      )}
    </div>
  );
}

export function LoginShowcase({ modo, entrando }: { modo: LoginMode; entrando: boolean }) {
  if (entrando) {
    return (
      <div className="flex min-h-screen flex-1" role="status" aria-label="Abriendo ContabFlow">
        <VistaApp modo={modo} cargando />
      </div>
    );
  }
  return (
    <aside aria-label="Próximo vencimiento y vista de ContabFlow" className="relative flex flex-col overflow-hidden bg-[#0B57B8] p-5 text-white lg:min-h-screen lg:flex-1 lg:p-0 lg:pl-12 lg:pt-12 xl:pl-14 xl:pt-14">
      <svg viewBox="0 0 800 860" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 hidden h-full w-full lg:block">
        <path fill="#08408C" d="M0 620C240 640 560 520 800 90V860H0z" />
        <path fill="#38A848" d="M0 560C250 590 540 440 800 0V96C560 500 260 640 0 604z" />
        <path fill="#6CC04A" d="M690 38h22v22h-22zM652 76h16v16h-16z" />
        <path fill="#8FD0FF" d="M728 84h16v16h-16z" />
      </svg>
      <p className={`relative mb-5 hidden max-w-[15em] pr-6 text-[32px] leading-[1.1] lg:block xl:text-[38px] ${TITULAR}`}>{VISTAS[modo].titular}</p>
      <Vencimiento />
      <div className="mt-7 hidden flex-1 lg:flex">
        <VistaApp key={modo} modo={modo} cargando={false} />
      </div>
    </aside>
  );
}
