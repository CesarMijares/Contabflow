'use client';

import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';

/**
 * Panel del login: vistas previas de lo que se hace dentro de ContabFlow (una a la vez,
 * se desvanece y entra la siguiente) y el calendario de declaraciones mensuales del SRI.
 * Cifras ilustrativas que cuadran entre sí: factura → cobro → balance → formulario 104.
 */
type Fila = { etiqueta: string; valor: string; total?: boolean };
type Vista = { titulo: string; estado: string; filas: Fila[]; chips: string[]; nombre: string };

const VISTAS: Vista[] = [
  {
    nombre: 'Factura autorizada',
    titulo: 'Factura 001-001-000000257',
    estado: 'AUTORIZADA · SRI',
    filas: [
      { etiqueta: 'Cliente', valor: 'Comercial Andina S.A.' },
      { etiqueta: 'Subtotal 15 %', valor: '$ 5.000,00' },
      { etiqueta: 'IVA 15 %', valor: '$ 750,00' },
      { etiqueta: 'Total', valor: '$ 5.750,00', total: true },
    ],
    chips: ['RIDE PDF', 'XML firmado', 'Asiento generado'],
  },
  {
    nombre: 'Balance general',
    titulo: 'Balance general al 31/12/2025',
    estado: 'CUADRADO',
    filas: [
      { etiqueta: 'Activo', valor: '$ 28.420,00' },
      { etiqueta: 'Pasivo', valor: '$ 6.300,00' },
      { etiqueta: 'Patrimonio', valor: '$ 22.120,00' },
      { etiqueta: 'Diferencia', valor: '$ 0,00', total: true },
    ],
    chips: ['Estado de resultados', 'Libro mayor'],
  },
  {
    nombre: 'Formulario 104',
    titulo: 'Formulario 104 · noviembre 2026',
    estado: 'LISTO PARA REVISAR',
    filas: [
      { etiqueta: 'IVA en ventas', valor: '$ 750,00' },
      { etiqueta: 'Crédito tributario (compras)', valor: '$ 360,00' },
      { etiqueta: 'Retenciones recibidas', valor: '$ 0,00' },
      { etiqueta: 'IVA a pagar', valor: '$ 390,00', total: true },
    ],
    chips: ['Vence según noveno dígito', 'Exportar'],
  },
  {
    nombre: 'Cobro registrado',
    titulo: 'Cobro de la factura 000000257',
    estado: 'ASIENTO CUADRADO',
    filas: [
      { etiqueta: 'Bancos (debe)', valor: '$ 5.750,00' },
      { etiqueta: 'Cuentas por cobrar (haber)', valor: '$ 5.750,00' },
      { etiqueta: 'Saldo del cliente', valor: '$ 0,00' },
      { etiqueta: 'Diferencia del asiento', valor: '$ 0,00', total: true },
    ],
    chips: ['Transferencia', 'Conciliado'],
  },
];

/** Día de vencimiento de las declaraciones mensuales según el noveno dígito del RUC. */
const CALENDARIO_SRI: [string, number][] = [
  ['1', 10], ['2', 12], ['3', 14], ['4', 16], ['5', 18],
  ['6', 20], ['7', 22], ['8', 24], ['9', 26], ['0', 28],
];

const INTERVALO_MS = 4000;

export function LoginPreview() {
  const [activa, setActiva] = useState(0);
  const [reproduciendo, setReproduciendo] = useState(true);
  const [encima, setEncima] = useState(false);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setReproduciendo(false);
  }, []);

  useEffect(() => {
    if (!reproduciendo || encima) return;
    const timer = window.setInterval(() => setActiva((i) => (i + 1) % VISTAS.length), INTERVALO_MS);
    return () => window.clearInterval(timer);
  }, [reproduciendo, encima]);

  return (
    <section aria-label="Lo que haces en ContabFlow" className="flex min-w-0 flex-1 basis-[440px] flex-col gap-[18px] py-1">
      <div className="flex flex-col gap-2">
        <span className="font-mono text-xs tracking-[0.12em] text-[#86EFAC]">DENTRO DE CONTABFLOW</span>
        <h2 className="text-[26px] font-bold leading-tight text-white">
          Del comprobante al estado financiero, sin salir de la app.
        </h2>
      </div>

      <div className="flex flex-col gap-3" onMouseEnter={() => setEncima(true)} onMouseLeave={() => setEncima(false)}>
        <div className="relative h-[232px]" aria-live={reproduciendo ? 'off' : 'polite'}>
          {VISTAS.map((vista, i) => {
            const visible = i === activa;
            return (
              <article
                key={vista.titulo}
                aria-hidden={!visible}
                className={`absolute inset-0 flex flex-col gap-3.5 rounded-[14px] bg-white px-[22px] py-[18px] text-slate-950 transition-[opacity,transform] duration-[450ms] ease-out motion-reduce:transition-none ${
                  visible ? 'pointer-events-auto translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold text-slate-600">{vista.titulo}</span>
                  <span className="whitespace-nowrap rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900">
                    {vista.estado}
                  </span>
                </div>
                <dl className="flex flex-col gap-1.5">
                  {vista.filas.map((fila) => (
                    <div
                      key={fila.etiqueta}
                      className={`flex justify-between gap-3 text-sm ${
                        fila.total ? 'border-t border-slate-200 pt-2 font-bold text-slate-950' : 'text-slate-600'
                      }`}
                    >
                      <dt>{fila.etiqueta}</dt>
                      <dd className="font-mono font-medium tabular-nums">{fila.valor}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-2">
                  {vista.chips.map((chip) => (
                    <span key={chip} className="rounded-md bg-blue-50 px-2 py-1 text-xs text-[#0B57B8]">
                      {chip}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setReproduciendo((r) => !r)}
            aria-label={reproduciendo ? 'Pausar vista previa' : 'Reanudar vista previa'}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#24508F] text-[#E8EEF8] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {reproduciendo ? <Pause className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="h-3.5 w-3.5" fill="currentColor" />}
          </button>
          {VISTAS.map((vista, i) => (
            <button
              key={vista.nombre}
              type="button"
              onClick={() => setActiva(i)}
              aria-label={`Ver: ${vista.nombre}`}
              aria-current={i === activa}
              className="flex h-11 min-w-11 items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <span
                className={`block h-2 rounded-full transition-[width,background-color] duration-300 ${
                  i === activa ? 'w-7 bg-[#86EFAC]' : 'w-2 bg-[#4D6A99]'
                }`}
              />
            </button>
          ))}
          <span className="ml-auto text-xs text-[#A9BBDA]">
            {activa + 1} de {VISTAS.length} · {VISTAS[activa].nombre}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 border-t border-[#24508F] pt-4">
        <h3 id="calendario-sri" className="text-[15px] font-semibold text-white">
          Declaraciones mensuales: día de vencimiento según el noveno dígito del RUC
        </h3>
        <div role="table" aria-labelledby="calendario-sri" className="grid grid-cols-10 gap-1.5">
          {CALENDARIO_SRI.map(([digito, dia]) => (
            <div
              key={digito}
              role="cell"
              className="flex flex-col items-center gap-px rounded-lg border border-[#24508F] bg-[#13386F]/70 px-0.5 py-1.5"
            >
              <span className="text-[11px] text-[#A9BBDA]">{digito}</span>
              <span className="font-mono text-base font-semibold text-white">{dia}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#A9BBDA]">Fin de semana o feriado: pasa al siguiente día hábil.</p>
      </div>
    </section>
  );
}
