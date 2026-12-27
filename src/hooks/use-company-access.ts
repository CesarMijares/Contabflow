'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { evaluateAccess } from '@/lib/access-control';
import type { ModuleOverrides } from '@/lib/plan-matrix';

type Company = {
  id: string;
  name: string;
  plan?: string;
  status?: string;
  subscriptionStatus?: string | null;
  planExpiresAt?: unknown;
  moduleOverrides?: ModuleOverrides | null;
};

type Membership = {
  role?: string | null;
};

type AccessPayload = {
  company: Company | null;
  membership: Membership | null;
};

export function useCompanyAccess(pathname?: string) {
  const { user, userProfile } = useAuth();
  const [payload, setPayload] = useState<AccessPayload>({ company: null, membership: null });
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadAccess() {
      if (!user || !userProfile?.activeCompanyId) {
        setPayload({ company: null, membership: null });
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch(
          `/api/company/access?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const result = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(result?.error || 'No se pudo validar el acceso a la empresa.');
        }

        if (!cancelled) {
          setPayload({
            company: result?.company ?? null,
            membership: result?.membership ?? null,
          });
        }
      } catch {
        if (!cancelled) {
          setPayload({ company: null, membership: null });
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadAccess();

    return () => {
      cancelled = true;
    };
  }, [user, userProfile?.activeCompanyId]);

  const company = payload.company;
  const membership = payload.membership;
  const role = membership?.role || userProfile?.role || null;
  const plan = company?.plan || userProfile?.plan || 'trial';
  const subscriptionStatus = company?.subscriptionStatus || userProfile?.subscriptionStatus || null;
  const companyStatus = company?.status || userProfile?.status || 'active';
  const planExpiresAt = company?.planExpiresAt ?? userProfile?.planExpiresAt ?? null;
  const moduleOverrides = company?.moduleOverrides ?? null;

  const access = useMemo(
    () =>
      pathname
        ? evaluateAccess(pathname, {
            role,
            plan,
            subscriptionStatus,
            companyStatus,
            planExpiresAt,
            moduleOverrides,
          })
        : null,
    [companyStatus, moduleOverrides, pathname, plan, planExpiresAt, role, subscriptionStatus]
  );

  return {
    company,
    membership,
    role,
    plan,
    subscriptionStatus,
    companyStatus,
    planExpiresAt,
    moduleOverrides,
    access,
    isLoading,
  };
}
