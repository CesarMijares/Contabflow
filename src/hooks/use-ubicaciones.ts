'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import type { Asociacion } from '@/lib/ubicaciones';

/** Catálogo de asociaciones y pasillos de la empresa activa. `asociaciones` es null mientras carga. */
export function useUbicaciones() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const [asociaciones, setAsociaciones] = useState<Asociacion[] | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setError('');
    try {
      const res = await fetch(`/api/ubicaciones?companyId=${encodeURIComponent(companyId)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      setAsociaciones(data.asociaciones ?? []);
      setVersion(data.version ?? 0);
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar las ubicaciones.');
    }
  }, [user, companyId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return { asociaciones, version, error, cargar };
}
