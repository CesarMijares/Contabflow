'use client';

import Link from 'next/link';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { cuentaSugerida, opcionesPara, type MapaUsos, type OpcionDinero, type UsoId } from '@/lib/money-accounts';

export type CuentasDinero = { opciones: OpcionDinero[]; usos: MapaUsos };
export const SIN_CUENTAS: CuentasDinero = { opciones: [], usos: {} };

/** Cuenta de donde sale o a donde entra el dinero (O-26): viene la del uso y se puede cambiar en esta operación. */
export function MoneyAccountField({
  datos,
  uso,
  metodo,
  value,
  onChange,
  label,
}: {
  datos: CuentasDinero;
  uso: UsoId;
  metodo: string;
  /** Vacío = la sugerida. */
  value: string;
  onChange: (accountId: string) => void;
  label: string;
}) {
  const opciones = opcionesPara(datos.opciones, datos.usos, uso, metodo);
  const sugerida = cuentaSugerida(datos.opciones, datos.usos, uso, metodo);
  const actual = opciones.some((o) => o.id === value) ? value : (sugerida?.id ?? '');
  return (
    <div className="min-w-0 space-y-1">
      <Label>{label}</Label>
      {opciones.length ? (
        <SearchableSelect
          ariaLabel={label}
          value={actual}
          onValueChange={onChange}
          searchPlaceholder="Banco, número o código…"
          items={opciones.map((o) => ({ value: o.id, label: o.etiqueta, description: `${o.code} ${o.name}`, keywords: `${o.code} ${o.name}` }))}
        />
      ) : (
        <p className="text-sm text-amber-800">
          No hay una cuenta de {metodo === 'efectivo' ? 'caja' : 'banco'}.{' '}
          <Link href="/cuentas-bancarias" className="underline">
            Regístrala aquí
          </Link>
          .
        </p>
      )}
    </div>
  );
}
