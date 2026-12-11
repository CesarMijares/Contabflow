'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hoyEcuador } from '@/lib/fecha-ecuador';

/**
 * Listas por período con "Cargar 50 más" (ítem 48, prototipo p48 aprobado).
 * El servidor entrega páginas de 50, de la más reciente a la más antigua.
 */

export type PeriodKey = 'mes' | '30d' | '3m' | 'anio' | 'todo' | 'custom';
export type Period = { key: PeriodKey; from: string; to: string };

const LABELS: Record<PeriodKey, string> = {
  mes: 'Este mes',
  '30d': 'Últimos 30 días',
  '3m': 'Últimos 3 meses',
  anio: 'Este año',
  todo: 'Todo',
  custom: 'Elegir fechas',
};

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function periodFor(key: PeriodKey, custom?: { from: string; to: string }): Period {
  const today = hoyEcuador();
  switch (key) {
    case 'mes':
      return { key, from: `${today.slice(0, 7)}-01`, to: today };
    case '30d':
      return { key, from: shift(today, -29), to: today };
    case '3m': {
      const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 2);
      return { key, from: d.toISOString().slice(0, 10), to: today };
    }
    case 'anio':
      return { key, from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'todo':
      return { key, from: '', to: '' };
    case 'custom':
      return { key, from: custom?.from ?? `${today.slice(0, 7)}-01`, to: custom?.to ?? today };
  }
}

/** Parámetros de la petición: período, página siguiente y búsqueda por número exacto. */
export function listParams(period: Period, extra: { cursor?: string | null; numero?: string; solo?: boolean } = {}) {
  const p = new URLSearchParams();
  if (period.from) p.set('from', period.from);
  if (period.to) p.set('to', period.to);
  if (extra.cursor) p.set('cursor', extra.cursor);
  if (extra.numero) p.set('numero', extra.numero.trim());
  if (extra.solo) p.set('solo', 'lista');
  return p.toString();
}

export function PeriodBar({
  period,
  onChange,
  options = ['mes', '3m', 'anio', 'custom'],
  numberLabel,
  onNumberSearch,
}: {
  period: Period;
  onChange: (period: Period) => void;
  options?: PeriodKey[];
  /** Si se pasa, aparece la búsqueda por número exacto en toda la base. */
  numberLabel?: string;
  onNumberSearch?: (numero: string) => void;
}) {
  const [numero, setNumero] = useState('');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap overflow-hidden rounded-md border text-sm" role="radiogroup" aria-label="Período">
          {options.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={period.key === key}
              onClick={() => onChange(periodFor(key, period.key === 'custom' ? period : undefined))}
              className={`border-r px-3 py-2 last:border-r-0 ${period.key === key ? 'bg-[#1e61f0] font-semibold text-white' : 'hover:bg-muted'}`}
            >
              {LABELS[key]}
            </button>
          ))}
        </div>
        {period.key === 'custom' ? (
          <div className="flex items-center gap-2 text-sm">
            <Input type="date" aria-label="Desde" className="h-9 w-40" value={period.from} max={period.to} onChange={(e) => e.target.value && onChange({ ...period, from: e.target.value })} />
            <span className="text-muted-foreground">a</span>
            <Input type="date" aria-label="Hasta" className="h-9 w-40" value={period.to} min={period.from} onChange={(e) => e.target.value && onChange({ ...period, to: e.target.value })} />
          </div>
        ) : null}
        {onNumberSearch ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (numero.trim()) onNumberSearch(numero.trim());
            }}
          >
            <Input aria-label={numberLabel ?? 'Número exacto'} className="h-9 w-56" placeholder={numberLabel ?? 'Número exacto'} value={numero} onChange={(e) => setNumero(e.target.value)} />
            <Button type="submit" variant="outline" size="sm" className="h-9" disabled={!numero.trim()}>
              <Search className="mr-1.5 h-4 w-4" />
              Buscar
            </Button>
          </form>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Se carga en páginas de 50, de lo más reciente a lo más antiguo.{onNumberSearch ? ' El número exacto se busca en todos los registros; el buscador de la tabla, en lo ya cargado.' : ''}
      </p>
    </div>
  );
}

export function LoadMore({ count, period, hasMore, loading, onClick }: { count: number; period: Period; hasMore: boolean; loading: boolean; onClick: () => void }) {
  const label = period.key === 'custom' ? `${period.from} a ${period.to}` : LABELS[period.key].toLowerCase();
  return (
    <div className="flex items-center justify-center gap-4 py-3 text-sm text-muted-foreground">
      <span>
        Mostrando {count.toLocaleString('es-EC')} · {label}
      </span>
      {hasMore ? (
        <Button variant="outline" size="sm" onClick={onClick} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Cargar 50 más
        </Button>
      ) : null}
    </div>
  );
}

/** Traduce el selector de período que ya tenían algunas pantallas (Hoy, Este mes, Este año, Rango, Todos). */
export type LegacyPeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function legacyPeriod(filter: LegacyPeriodFilter, range?: { from?: Date; to?: Date }): Period {
  const today = hoyEcuador();
  switch (filter) {
    case 'TODAY':
      return { key: 'custom', from: today, to: today };
    case 'THIS_MONTH':
      return periodFor('mes');
    case 'THIS_YEAR':
      return periodFor('anio');
    case 'CUSTOM':
      if (!range?.from) return periodFor('todo');
      return { key: 'custom', from: localIso(range.from), to: localIso(range.to ?? range.from) };
    case 'ALL':
    default:
      return periodFor('todo');
  }
}

/** Facturas de los últimos 12 meses para elegir en una nota de crédito o débito (todas las páginas). */
export async function fetchInvoicesForNotes(companyId: string, token: string) {
  const from = shift(hoyEcuador(), -365);
  const all: any[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 40; i += 1) {
    const qs: string = `companyId=${encodeURIComponent(companyId)}&solo=lista&limit=200&from=${from}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const response: Response = await fetch(`/api/facturacion/list?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
    const result: any = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || 'No se pudieron cargar las facturas');
    all.push(...(result?.facturas ?? []));
    cursor = result?.nextCursor ?? null;
    if (!cursor) break;
  }
  return all;
}
