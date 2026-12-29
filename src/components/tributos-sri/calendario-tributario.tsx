'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/contexts/auth-context';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import {
  ULTIMO_ANIO_CON_FERIADOS,
  feriadosDelMes,
  motivoTraslado,
  novenoDigito,
  proximosVencimientos,
  tituloCorto,
  vencimientosDelMes,
  type Deadline,
  type TaxProfile,
} from '@/lib/tax-calendar';
import { layoutTimelineLabels } from '@/lib/timeline-labels';

/**
 * Calendario tributario (diseño B+C aprobado): bloque azul con la cuenta regresiva,
 * línea de tiempo, calendario del mes y detalle del día elegido.
 */

type Grupo = { fecha: string; items: Deadline[]; dias: number };
type Estado = { cargando: boolean; perfil: TaxProfile | null; sinAcceso: boolean };

const DOW = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const HORIZONTE = 70;

const fechaUtc = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const fmt = (fecha: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-EC', { timeZone: 'UTC', ...opts }).format(fechaUtc(fecha));
const fechaLarga = (fecha: string) => fmt(fecha, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
const fechaCorta = (fecha: string) => fmt(fecha, { day: 'numeric', month: 'short' }).replace('.', '');
const capital = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const diasEntre = (a: string, b: string) => Math.round((fechaUtc(b).getTime() - fechaUtc(a).getTime()) / 864e5);

const cuandoVence = (dias: number) =>
  dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : dias > 1 ? `Vence en ${dias} días` : `Venció hace ${-dias} día${dias === -1 ? '' : 's'}`;

function agrupar(items: Deadline[]): Grupo[] {
  const porFecha = new Map<string, Deadline[]>();
  for (const item of items) porFecha.set(item.vence, [...(porFecha.get(item.vence) ?? []), item]);
  return [...porFecha.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, lista]) => ({ fecha, items: lista, dias: lista[0].diasRestantes }));
}

const ETIQUETA_CELDA: Record<Deadline['kind'], string> = {
  iva_mensual: 'IVA 104',
  retenciones: '103',
  ats_mensual: 'ATS',
  iva_semestral: 'IVA sem.',
  retenciones_semestral: '103 sem.',
  ats_semestral: 'ATS sem.',
  renta: 'Renta',
  rdep: 'RDEP',
  anticipo_utilidades: 'Anticipo util.',
  agp: 'AGP',
  rebefics: 'REBEFICS',
  adi: 'ADI',
  patrimonial: 'Patrimonial',
  opr_ipt: 'OPR/IPT',
  ict: 'ICT',
  isd_anual: 'ISD anual',
  proyeccion_gastos: 'Proy. gastos',
};

const accion = (kind: Deadline['kind']) => (kind.startsWith('ats') ? 'Generar' : 'Preparar');

/** Perfil fiscal de la empresa activa. Sin permiso o sin plan, el calendario no se muestra. */
export function useTaxProfile(): Estado {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;
  const [estado, setEstado] = useState<Estado>({ cargando: true, perfil: null, sinAcceso: false });

  useEffect(() => {
    let vigente = true;
    if (!user || !companyId) {
      setEstado({ cargando: false, perfil: null, sinAcceso: true });
      return;
    }
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/tributos-sri/calendario?companyId=${encodeURIComponent(companyId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!vigente) return;
        if (!res.ok) setEstado({ cargando: false, perfil: null, sinAcceso: true });
        else setEstado({ cargando: false, perfil: (data?.perfil ?? null) as TaxProfile | null, sinAcceso: false });
      } catch {
        if (vigente) setEstado({ cargando: false, perfil: null, sinAcceso: true });
      }
    })();
    return () => {
      vigente = false;
    };
  }, [user, companyId]);

  return estado;
}

function Hero({ grupo, href, sinRuc }: { grupo: Grupo | null; href: string; sinRuc: boolean }) {
  if (sinRuc) {
    return (
      <div className="flex flex-col gap-3 rounded-xl bg-gradient-to-br from-blue-900 to-blue-600 p-5 text-white sm:flex-row sm:items-center">
        <div>
          <p className="text-sm opacity-85">Calendario tributario</p>
          <h3 className="text-lg font-bold">Registra el RUC de tu empresa para ver tus vencimientos</h3>
        </div>
        <Link href="/configuracion-fiscal" className="rounded-lg bg-white px-4 py-2.5 text-center text-sm font-bold text-blue-900 sm:ml-auto">
          Configuración fiscal →
        </Link>
      </div>
    );
  }
  if (!grupo) {
    return (
      <div className="rounded-xl bg-gradient-to-br from-blue-900 to-blue-600 p-5 text-white">
        <p className="text-sm opacity-85">Próximo vencimiento</p>
        <h3 className="text-lg font-bold">Sin vencimientos en los próximos {HORIZONTE} días</h3>
      </div>
    );
  }
  const n = grupo.items.length;
  return (
    <div className="flex flex-wrap items-center gap-5 rounded-xl bg-gradient-to-br from-blue-900 to-blue-600 px-5 py-4 text-white">
      <div className="min-w-[56px] text-center">
        <div className="text-4xl font-extrabold leading-none">{grupo.dias === 0 ? 'Hoy' : grupo.dias}</div>
        {grupo.dias > 0 ? <div className="text-sm opacity-85">día{grupo.dias === 1 ? '' : 's'}</div> : null}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm opacity-85">Próximo vencimiento · {fechaLarga(grupo.fecha)}</p>
        <h3 className="mt-1 text-lg font-bold">
          {n === 1 ? grupo.items[0].titulo : `${n} declaraciones vencen juntas`}
        </h3>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {grupo.items.map((item) => (
            <span key={item.id} className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold">
              {tituloCorto(item)}
            </span>
          ))}
        </div>
      </div>
      <Link
        href={href}
        className="w-full whitespace-nowrap rounded-lg bg-white px-4 py-2.5 text-center text-sm font-bold text-blue-900 hover:bg-blue-50 sm:ml-auto sm:w-auto"
      >
        {n === 1 ? 'Preparar declaración →' : 'Preparar declaraciones →'}
      </Link>
    </div>
  );
}

function LineaDeTiempo({ hoy, grupos }: { hoy: string; grupos: Grupo[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(600);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(([entry]) => setAncho(entry.contentRect.width));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  if (grupos.length === 0) return null;
  const fin = grupos[1]?.fecha ?? fechaUtc(grupos[0].fecha).toISOString().slice(0, 10);
  const total = Math.max(diasEntre(hoy, fin), 1) + (grupos[1] ? 0 : 10);
  const pos = (fecha: string) => Math.min(1, Math.max(0, diasEntre(hoy, fecha) / total));
  const finIso = new Date(fechaUtc(hoy).getTime() + total * 864e5).toISOString().slice(0, 10);
  const feriados: string[] = [];
  for (let d = 0; d <= total; d += 1) {
    const f = new Date(fechaUtc(hoy).getTime() + d * 864e5).toISOString().slice(0, 10);
    if (feriadosDelMes(Number(f.slice(0, 4)), Number(f.slice(5, 7))).includes(f)) feriados.push(f);
  }
  const visibles = grupos.slice(0, 2);
  const compacto = ancho < 420;
  const textoGrupo = (g: Grupo) =>
    g.items.length === 1
      ? `${fechaCorta(g.fecha)} · ${tituloCorto(g.items[0])}`
      : compacto
        ? `${fechaCorta(g.fecha)} · ${g.items.length} declaraciones`
        : `${fechaCorta(g.fecha)} · ${g.items.map((i) => tituloCorto(i).split(' ')[0]).join(', ')}`;

  const etiquetas = layoutTimelineLabels(
    [
      { id: 'hoy', pos: 0, text: `Hoy · ${fechaCorta(hoy)}`, prefer: 'bottom' as const },
      ...visibles.map((g) => ({ id: g.fecha, pos: pos(g.fecha), text: textoGrupo(g), prefer: 'top' as const })),
      ...feriados.map((f) => ({ id: `f-${f}`, pos: pos(f), text: `${fechaCorta(f)} · Feriado`, prefer: 'bottom' as const, strict: true })),
    ],
    ancho
  );
  const color = (id: string) =>
    id === 'hoy' ? 'bg-blue-600' : id.startsWith('f-') ? 'bg-slate-400' : id === visibles[0]?.fecha ? 'bg-red-600' : 'bg-amber-500';
  const colorTexto = (id: string) =>
    id === 'hoy' || id.startsWith('f-') ? 'text-slate-500' : id === visibles[0]?.fecha ? 'font-bold text-red-600' : 'font-bold text-amber-700';
  const progreso = visibles[0] ? pos(visibles[0].fecha) * 100 : 0;

  return (
    <div className="mb-5">
      <div className="mb-1.5 flex justify-between text-xs text-slate-500">
        <b className="text-[13px] text-slate-900">Próximos {diasEntre(hoy, finIso)} días</b>
        <span>{grupos[1] ? 'hasta el siguiente vencimiento' : ''}</span>
      </div>
      <div ref={ref} className="relative mx-1.5 h-16" role="list" aria-label="Línea de tiempo de vencimientos">
        <div
          className="absolute inset-x-0 top-[31px] h-1 rounded"
          style={{ background: `linear-gradient(90deg,#2563eb 0 ${progreso}%,#e2e8f0 ${progreso}% 100%)` }}
        />
        {etiquetas.map((e) => (
          <div key={e.id} role="listitem" title={e.text}>
            <span
              className={`absolute top-[26px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_#cbd5e1] ${color(e.id)}`}
              style={{ left: `${e.pos * 100}%` }}
            />
            {e.row ? (
              <span
                className={`absolute whitespace-nowrap text-xs leading-tight ${e.row === 'top' ? 'top-0' : 'top-[46px]'} ${colorTexto(e.id)} ${
                  e.align === 'left' ? '' : e.align === 'right' ? '-translate-x-full' : '-translate-x-1/2'
                }`}
                style={{ left: `calc(${e.pos * 100}% ${e.align === 'left' ? '- 7px' : e.align === 'right' ? '+ 7px' : ''})` }}
              >
                {e.text}
              </span>
            ) : (
              <span className="sr-only">{e.text}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Mes({
  perfil,
  hoy,
  anio,
  mes,
  seleccion,
  onSeleccion,
}: {
  perfil: TaxProfile;
  hoy: string;
  anio: number;
  mes: number;
  seleccion: string | null;
  onSeleccion: (fecha: string) => void;
}) {
  const vencimientos = useMemo(() => vencimientosDelMes(perfil, anio, mes, { hoy: fechaUtc(hoy) }), [perfil, anio, mes, hoy]);
  const feriados = useMemo(() => new Set(feriadosDelMes(anio, mes)), [anio, mes]);
  const primero = new Date(Date.UTC(anio, mes - 1, 1, 12));
  const desplazamiento = (primero.getUTCDay() + 6) % 7;
  const inicio = new Date(primero.getTime() - desplazamiento * 864e5);
  const celdas = Array.from({ length: 42 }, (_, i) => new Date(inicio.getTime() + i * 864e5).toISOString().slice(0, 10));
  const filas = celdas[35].slice(5, 7) === String(mes).padStart(2, '0') ? 42 : 35;

  return (
    <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
      {DOW.map((d) => (
        <div key={d} className="pb-1 text-center text-[11px] font-bold text-slate-400">
          {d}
        </div>
      ))}
      {celdas.slice(0, filas).map((fecha) => {
        const delMes = Number(fecha.slice(5, 7)) === mes;
        const items = delMes ? vencimientos.filter((v) => v.vence === fecha) : [];
        const feriado = delMes && feriados.has(fecha);
        const pasado = fecha < hoy;
        const clases = [
          'relative h-11 rounded-lg border p-1 text-left text-xs sm:h-14 sm:p-1.5 sm:text-[13px]',
          !delMes ? 'border-transparent text-slate-300' : 'text-slate-700',
          feriado ? 'bg-slate-50 text-slate-400' : '',
          items.length ? (pasado ? 'bg-red-50/50' : 'bg-red-50') : '',
          fecha === hoy
            ? 'border-2 border-blue-600'
            : !delMes
              ? ''
              : items.length
                ? pasado ? 'border-red-100' : 'border-red-300'
                : 'border-slate-100',
          seleccion === fecha ? 'ring-2 ring-red-600' : '',
          delMes ? 'hover:bg-slate-50' : '',
        ].join(' ');
        const etiqueta = items.length ? (items.length === 1 ? ETIQUETA_CELDA[items[0].kind] : `${items.length} vencen`) : feriado ? 'Feriado' : '';
        return (
          <button
            key={fecha}
            type="button"
            disabled={!delMes}
            onClick={() => onSeleccion(fecha)}
            className={clases}
            aria-label={`${fechaLarga(fecha)}${etiqueta ? `: ${etiqueta}` : ''}`}
            aria-pressed={seleccion === fecha}
          >
            {Number(fecha.slice(8, 10))}
            {etiqueta ? (
              <span
                className={`absolute inset-x-2 bottom-1.5 h-1.5 overflow-hidden rounded text-[0px] sm:inset-x-1 sm:bottom-1 sm:h-auto sm:px-1 sm:text-center sm:text-[10px] sm:font-bold sm:text-white ${
                  items.length ? (pasado ? 'bg-red-300' : 'bg-red-600') : 'bg-slate-400'
                } whitespace-nowrap`}
              >
                {etiqueta}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function DetalleDia({
  perfil,
  hoy,
  fecha,
  siguiente,
  href,
}: {
  perfil: TaxProfile;
  hoy: string;
  fecha: string;
  siguiente: Grupo | null;
  href: string;
}) {
  const anio = Number(fecha.slice(0, 4));
  const mes = Number(fecha.slice(5, 7));
  const items = vencimientosDelMes(perfil, anio, mes, { hoy: fechaUtc(hoy) }).filter((v) => v.vence === fecha);
  const feriado = feriadosDelMes(anio, mes).includes(fecha);
  const dias = diasEntre(hoy, fecha);
  const digito = novenoDigito(perfil.ruc);
  const traslado = items.length && digito !== null ? motivoTraslado(anio, mes, digito) : null;
  const trasladoSiguiente =
    siguiente && digito !== null
      ? motivoTraslado(Number(siguiente.fecha.slice(0, 4)), Number(siguiente.fecha.slice(5, 7)), digito)
      : null;

  return (
    <div>
      <h3 className="text-[15px] font-semibold">{capital(fechaLarga(fecha))}</h3>
      <p className="text-sm text-slate-500">
        {items.length ? cuandoVence(dias) : feriado ? 'Feriado nacional' : 'Sin vencimientos este día'}
      </p>
      {items.map((item) => (
        <div key={item.id} className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3">
          <b className="text-sm">{capital(item.titulo)}</b>
          {dias >= 0 ? (
            <Link href={href} className="whitespace-nowrap text-xs font-semibold text-blue-600 hover:underline">
              {accion(item.kind)} →
            </Link>
          ) : null}
        </div>
      ))}
      {traslado ? <p className="mt-2 text-xs text-slate-500">{traslado}</p> : null}
      {siguiente ? (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <b className="text-[13px]">Después</b>
          <p className="mt-1.5 text-[13px] text-slate-700">
            {capital(fmt(siguiente.fecha, { weekday: 'short', day: 'numeric', month: 'long' }).replace('.', '').replace(',', ''))} ·{' '}
            {siguiente.items.map((i) => tituloCorto(i).replace(/ \w{3}$/, '')).join(', ')}{' '}
            <span className="font-semibold text-green-600">
              {siguiente.dias === 0 ? 'hoy' : `en ${siguiente.dias} día${siguiente.dias === 1 ? '' : 's'}`}
            </span>
          </p>
          {trasladoSiguiente ? <p className="mt-1 text-xs text-slate-500">{trasladoSiguiente}</p> : null}
        </div>
      ) : null}
      <p className="mt-3 text-xs text-slate-500">
        Confirma siempre en{' '}
        <a href="https://srienlinea.sri.gob.ec" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
          SRI en línea
        </a>
        .
      </p>
    </div>
  );
}

/** Solo el bloque azul del próximo vencimiento (para el Resumen). */
export function ProximoVencimientoHero({ href = '/tributos-sri#calendario' }: { href?: string }) {
  const { cargando, perfil, sinAcceso } = useTaxProfile();
  const grupo = useMemo(() => (perfil ? agrupar(proximosVencimientos(perfil, { horizonteDias: HORIZONTE }))[0] ?? null : null), [perfil]);
  if (cargando || sinAcceso || !perfil) return null;
  return <Hero grupo={grupo} href={href} sinRuc={novenoDigito(perfil.ruc) === null} />;
}

/** Calendario completo (para Tributos SRI). */
export function CalendarioTributario({ prepararHref = '#centro-formularios' }: { prepararHref?: string }) {
  const { cargando, perfil, sinAcceso } = useTaxProfile();
  if (cargando || sinAcceso || !perfil) return null;
  return <CalendarioTributarioVista perfil={perfil} prepararHref={prepararHref} />;
}

/** Vista del calendario con un perfil ya cargado. `hoy` solo se fija en pruebas. */
export function CalendarioTributarioVista({
  perfil,
  prepararHref = '#centro-formularios',
  hoy = hoyEcuador(),
}: {
  perfil: TaxProfile;
  prepararHref?: string;
  hoy?: string;
}) {
  const grupos = useMemo(
    () => agrupar(proximosVencimientos(perfil, { hoy: fechaUtc(hoy), horizonteDias: HORIZONTE })),
    [perfil, hoy]
  );
  const [vista, setVista] = useState(() => ({ anio: Number(hoy.slice(0, 4)), mes: Number(hoy.slice(5, 7)) }));
  const [seleccion, setSeleccion] = useState<string | null>(null);

  useEffect(() => {
    if (!seleccion && grupos[0]) setSeleccion(grupos[0].fecha);
  }, [grupos, seleccion]);

  const sinRuc = novenoDigito(perfil.ruc) === null;

  const mover = (delta: number) => {
    const total = vista.anio * 12 + vista.mes - 1 + delta;
    const nueva = { anio: Math.floor(total / 12), mes: (total % 12) + 1 };
    setVista(nueva);
    const enMes = vencimientosDelMes(perfil, nueva.anio, nueva.mes, { hoy: fechaUtc(hoy) })[0];
    setSeleccion(enMes?.vence ?? null);
  };
  const ultimoMes = vista.anio === ULTIMO_ANIO_CON_FERIADOS && vista.mes === 12;
  const actual = Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7));
  const primerMes = vista.anio * 12 + vista.mes <= actual - 12;
  const fechaDetalle = seleccion ?? grupos[0]?.fecha ?? null;
  const siguiente = fechaDetalle ? grupos.find((g) => g.fecha > fechaDetalle) ?? null : null;
  const nombreMes = capital(fmt(`${vista.anio}-${String(vista.mes).padStart(2, '0')}-01`, { month: 'long', year: 'numeric' }));

  return (
    <Card id="calendario" className="scroll-mt-4">
      <CardContent className="p-3 sm:p-6">
        <div className="mb-4 flex items-start gap-3">
          <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
          <div>
            <h2 className="text-lg font-semibold">Calendario tributario</h2>
            <p className="text-sm text-slate-500">
              {sinRuc ? 'Sin RUC registrado' : (
                <>
                  Noveno dígito de tu RUC:{' '}
                  <span className="rounded bg-blue-50 px-1.5 font-mono font-bold text-blue-700">{novenoDigito(perfil.ruc)}</span>
                  {' · '}fechas del SRI con feriados nacionales
                </>
              )}
            </p>
          </div>
        </div>

        <div className="mb-5">
          <Hero grupo={grupos[0] ?? null} href={prepararHref} sinRuc={sinRuc} />
        </div>

        {sinRuc ? null : (
          <>
            <LineaDeTiempo hoy={hoy} grupos={grupos} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => mover(-1)}
                    disabled={primerMes}
                    className="rounded-md border px-2.5 py-1.5 disabled:opacity-40"
                    aria-label="Mes anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex items-center gap-2">
                    <b className="text-[15px]">{nombreMes}</b>
                    {vista.anio * 12 + vista.mes !== actual ? (
                      <button
                        type="button"
                        onClick={() => {
                          setVista({ anio: Number(hoy.slice(0, 4)), mes: Number(hoy.slice(5, 7)) });
                          setSeleccion(grupos[0]?.fecha ?? null);
                        }}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Hoy
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => mover(1)}
                    disabled={ultimoMes}
                    className="rounded-md border px-2.5 py-1.5 disabled:opacity-40"
                    aria-label="Mes siguiente"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <Mes perfil={perfil} hoy={hoy} anio={vista.anio} mes={vista.mes} seleccion={seleccion} onSeleccion={setSeleccion} />
                <div className="mt-2.5 flex flex-wrap gap-3.5 text-xs text-slate-500">
                  <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm border-2 border-blue-600 align-[-1px]" />Hoy</span>
                  <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-red-600 align-[-1px]" />Vencimiento</span>
                  <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-slate-400 align-[-1px]" />Feriado</span>
                </div>
                {ultimoMes ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Los feriados están cargados hasta {ULTIMO_ANIO_CON_FERIADOS}; los meses siguientes se habilitan cuando se publiquen.
                  </p>
                ) : null}
              </div>
              {fechaDetalle ? (
                <DetalleDia perfil={perfil} hoy={hoy} fecha={fechaDetalle} siguiente={siguiente} href={prepararHref} />
              ) : (
                <p className="text-sm text-slate-500">Elige un día del calendario para ver su detalle.</p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
