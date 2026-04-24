'use client';

import { doc } from 'firebase/firestore';
import { useAuth } from '@/contexts/auth-context';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { evaluateAccess } from '@/lib/access-control';

type Company = {
  id: string;
  name: string;
  plan?: string;
  status?: string;
  subscriptionStatus?: string;
  planExpiresAt?: unknown;
};

type Membership = {
  role?: string;
};

export function useCompanyAccess(pathname?: string) {
  const { user, userProfile } = useAuth();
  const { firestore } = useFirebase();

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const membershipDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId || !user?.uid) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId, 'users', user.uid);
  }, [firestore, user?.uid, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);
  const { data: membership, isLoading: isMembershipLoading } = useDoc<Membership>(membershipDocRef);

  const role = membership?.role || userProfile?.role || null;
  const plan = company?.plan || userProfile?.plan || 'trial';
  const subscriptionStatus = company?.subscriptionStatus || userProfile?.subscriptionStatus || null;
  const companyStatus = company?.status || 'active';

  const access = pathname
    ? evaluateAccess(pathname, {
        role,
        plan,
        subscriptionStatus,
        companyStatus,
        planExpiresAt: company?.planExpiresAt,
      })
    : null;

  return {
    company,
    membership,
    role,
    plan,
    subscriptionStatus,
    companyStatus,
    planExpiresAt: company?.planExpiresAt ?? null,
    access,
    isLoading: isCompanyLoading || isMembershipLoading,
  };
}
