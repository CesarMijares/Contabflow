'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  MODULE_CATALOG,
  moduleState,
  normalizePlanId,
  PLAN_CATALOG,
  type ModuleId,
  type ModuleOverrides,
} from '@/lib/plan-matrix';

const STATE_LABELS: Record<string, string> = {
  incluido: 'Incluido en el plan',
  cortesia: 'Activo por cortesía',
  apagado: 'Apagado (override)',
  no_incluido: 'No incluido en el plan',
};

type Choice = 'auto' | 'on' | 'off';

function initialChoice(overrides: ModuleOverrides, moduleId: ModuleId): Choice {
  if (overrides[moduleId] === true) return 'on';
  if (overrides[moduleId] === false) return 'off';
  return 'auto';
}

/**
 * Matriz del plan en la ficha de empresa: módulos con su estado y control
 * de override (automático según plan / encendido por cortesía / apagado).
 * Solo se renderiza editable con permiso billing:write; el servidor vuelve
 * a exigirlo en /api/empresas/[id]/modulos.
 */
export function PlanMatrixForm({
  companyId,
  plan,
  moduleOverrides,
  canWrite,
}: {
  companyId: string;
  plan: string;
  moduleOverrides: ModuleOverrides;
  canWrite: boolean;
}) {
  const router = useRouter();
  const planId = normalizePlanId(plan);
  const [choices, setChoices] = useState<Record<ModuleId, Choice>>(() =>
    Object.fromEntries(MODULE_CATALOG.map((m) => [m.id, initialChoice(moduleOverrides, m.id)])) as Record<ModuleId, Choice>
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  async function save() {
    setBusy(true); setErr(''); setOk('');
    const overrides: ModuleOverrides = {};
    for (const mod of MODULE_CATALOG) {
      if (choices[mod.id] === 'on') overrides[mod.id] = true;
      if (choices[mod.id] === 'off') overrides[mod.id] = false;
    }
    try {
      const res = await fetch(`/api/empresas/${companyId}/modulos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ moduleOverrides: overrides, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la matriz de módulos.');
      setOk('Módulos actualizados.');
      router.refresh();
    } catch (e: any) {
      setErr(e?.message || 'No se pudo guardar la matriz de módulos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Módulo</th><th>Plan mínimo</th><th>Estado</th><th>Control</th></tr></thead>
        <tbody>{MODULE_CATALOG.map((mod) => (
          <tr key={mod.id}>
            <td><strong>{mod.label}</strong><div className="muted small">{mod.description}</div></td>
            <td>{PLAN_CATALOG[mod.minPlan].label}</td>
            <td>{STATE_LABELS[moduleState(planId, mod.id, moduleOverrides)]}</td>
            <td>
              <select
                value={choices[mod.id]}
                disabled={!canWrite || busy}
                aria-label={`Control del módulo ${mod.label}`}
                onChange={(e) => setChoices((c) => ({ ...c, [mod.id]: e.target.value as Choice }))}
              >
                <option value="auto">Automático según plan</option>
                <option value="on">Encendido (cortesía)</option>
                <option value="off">Apagado</option>
              </select>
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      {canWrite ? (
        <div className="sri-actions">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Motivo opcional, ej. cortesía 30 días por ticket SOP-0001"
            aria-label="Motivo del cambio de módulos"
          />
          <div className="actions-row">
            <button type="button" disabled={busy} onClick={save}>Guardar módulos</button>
          </div>
          {ok ? <p className="muted">{ok}</p> : null}
          {err ? <p className="error">{err}</p> : null}
        </div>
      ) : (
        <p className="muted">Tu rol no puede cambiar módulos (se requiere billing:write: operaciones o superadmin).</p>
      )}
    </div>
  );
}
