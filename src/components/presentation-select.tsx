'use client';

import { type Presentacion } from '@/lib/presentations';

type Props = {
  product?: { unidad_medida?: string; presentaciones?: Presentacion[] } | null;
  value: string;
  quantity: number;
  onChange: (presentacionId: string) => void;
};

/** Elige cómo se compra o vende el producto (H-05). No aparece si solo tiene la unidad base. */
export function PresentationSelect({ product, value, quantity, onChange }: Props) {
  const opciones = product?.presentaciones ?? [];
  if (!opciones.length) return null;
  const unidad = product?.unidad_medida || 'unidad';
  const elegida = opciones.find((p) => p.id === value);
  return (
    <div className="mt-2">
      <select
        aria-label="Presentación"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{unidad} (unidad base)</option>
        {opciones.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nombre}
          </option>
        ))}
      </select>
      {elegida ? (
        <p className="mt-1 text-xs text-muted-foreground">
          = {(quantity * elegida.factor).toLocaleString('es-EC', { maximumFractionDigits: 4 })} {unidad} en el Kardex
        </p>
      ) : null}
    </div>
  );
}
