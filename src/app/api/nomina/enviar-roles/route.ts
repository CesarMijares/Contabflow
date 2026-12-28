import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizePayroll, httpError, payrollFailure } from '@/lib/payroll-http';
import { listEmployees } from '@/lib/payroll-admin';
import { buildRolPagoEmail } from '@/lib/rol-pago-email';
import { sendEmail } from '@/lib/email';

const clean = (v: unknown) => String(v ?? '').trim();

/** M-25: envía a cada empleado con correo su rol de pago del periodo aprobado. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const periodo = clean(body.periodo);
    if (!companyId || !/^\d{4}-\d{2}$/.test(periodo)) throw httpError(400, 'Empresa y periodo (AAAA-MM) obligatorios.');
    const uid = await authorizePayroll(request, companyId, 'enviar roles de pago');
    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, rolSnap, empleados] = await Promise.all([
      companyRef.get(),
      companyRef.collection('roles_pago').doc(periodo).get(),
      listEmployees(companyId),
    ]);
    const rol = rolSnap.data();
    if (!rol || rol.status !== 'aprobado') throw httpError(409, 'Primero aprueba el rol de este periodo.');
    const empresa = clean(companySnap.data()?.companyName || companySnap.data()?.legalName || companySnap.data()?.name) || 'tu empresa';
    const correoPorId = new Map(empleados.map((e) => [e.id, clean((e as any).correo)]));
    let enviados = 0;
    let sinCorreo = 0;
    let errores = 0;
    for (const line of (rol.lines ?? []) as Record<string, any>[]) {
      const correo = correoPorId.get(String(line.employeeId)) || '';
      if (!correo) { sinCorreo += 1; continue; }
      const mensaje = buildRolPagoEmail(empresa, periodo, line);
      const r = await sendEmail({ to: correo, ...mensaje, idempotencyKey: `rol-${companyId}-${periodo}-${line.employeeId}-${Date.now()}` });
      if (r.status === 'sent') enviados += 1;
      else errores += 1;
    }
    await rolSnap.ref.set({ envioRoles: { enviados, sinCorreo, errores, at: FieldValue.serverTimestamp(), by: uid } }, { merge: true });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'nomina', description: `Envió roles de pago de ${periodo} por correo: ${enviados} enviados, ${sinCorreo} sin correo, ${errores} errores.` });
    return NextResponse.json({ success: true, enviados, sinCorreo, errores });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudieron enviar los roles de pago.');
  }
}
