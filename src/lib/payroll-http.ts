import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';

/** Nómina (ítem 43): dueño, administrador o contador, con plan Pro. */
export async function authorizePayroll(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'pro', 'Nómina', action, 'nomina');
  return decoded.uid;
}

export function payrollFailure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error?.code && /^(ACC|FIS)-/.test(String(error.code))) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

export const parsePeriod = (value: unknown) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 ? { year, month } : null;
};
