'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';

/**
 * Centro de costo de un documento nuevo (ítem 65): carga los centros activos y precarga el de
 * por defecto. Si la empresa no tiene centros o el rol no puede verlos, no se muestra nada y el
 * servidor aplica el de por defecto por su cuenta.
 */

type Center = { id: string; code: string; name: string; active: boolean };
export type CenterKind = 'sales' | 'purchases';

export function useCostCenter(kind: CenterKind) {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const [centers, setCenters] = useState<Center[]>([]);
  const [defaultId, setDefaultId] = useState('');
  const [required, setRequired] = useState(false);
  const [value, setValue] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancel = false;
    setReady(false);
    if (!user || !companyId) return;
    void (async () => {
      try {
        const res = await fetch(`/api/centros-costo?companyId=${encodeURIComponent(companyId)}`, {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (!res.ok || cancel) return;
        const data = await res.json();
        const active: Center[] = (data.centers ?? []).filter((c: Center) => c.active);
        const def = String(data.defaults?.[kind] ?? '');
        const usable = active.some((c) => c.id === def) ? def : '';
        setCenters(active);
        setDefaultId(usable);
        setRequired(Boolean(data.required));
        setValue(usable);
        setReady(true);
      } catch {
        /* Sin centros visibles: el servidor usa el de por defecto. */
      }
    })();
    return () => {
      cancel = true;
    };
  }, [user, companyId, kind]);

  /** Restablece el de por defecto (por ejemplo, al limpiar el formulario). */
  const reset = () => setValue(defaultId);

  return {
    centers,
    defaultId,
    required,
    value,
    setValue,
    reset,
    visible: ready && centers.length > 0,
    /** Lo que se manda al servidor: nada si no se cargó, para que use el de por defecto. */
    payload: ready && centers.length > 0 ? { centroCostoId: value } : {},
  };
}

export function CostCenterSelect({
  state,
  label = 'Centro de costo',
  className = '',
  disabled,
}: {
  state: ReturnType<typeof useCostCenter>;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  if (!state.visible) return null;
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1 flex items-center gap-1.5 font-medium">
        {label}
        {state.value && state.value === state.defaultId ? (
          <span className="rounded-full bg-indigo-100 px-2 py-px text-[11px] font-bold text-indigo-800">por defecto</span>
        ) : null}
      </span>
      <select
        aria-label={label}
        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
        value={state.value}
        disabled={disabled}
        onChange={(e) => state.setValue(e.target.value)}
      >
        {!state.required ? <option value="">Sin centro</option> : <option value="" disabled>Elige un centro</option>}
        {state.centers.map((c) => (
          <option key={c.id} value={c.id}>
            {c.code} · {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
